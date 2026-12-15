// Финансы: выручка, себестоимость, прибыль и недельный план переводов.
// Считаются только выданные заказы; себестоимость = cost_usd × курс (USD_KGS) по каталогу, как в ежедневном отчёте.
import { USD_KGS, FIN_WHERE, FIN_START_MS } from './catalog.js';
import { fzGetBalance } from './fazercards.js';
import { notify } from './notify.js';

const TZ = 6 * 3600 * 1000;            // Бишкек = UTC+6
const DAY = 86400000;
export const RESERVE_PCT = 0.03;       // 3% выручки остаётся на карте приёма: комиссии сети, курс, возвраты
export const TAX_FROM = FIN_START_MS;   // налог 2% считаем со дня подключения Finik и начала заказов, 5 ноября 2026 (налоговая 19.11: ноябрь–январь платим до 20 января 2027)
export const TAX_PCT = 0.02;           // единый налог ИП: 2% от всей выручки за вычетом возвратов (комиссии Finik и закупка не вычитаются), раз в 3 месяца
const taxOf = (rev, ts) => (ts < TAX_FROM ? 0 : Math.round(Math.max(0, rev) * TAX_PCT));
export const SOCIAL_MONTH = 1257;      // взнос в Соцфонд в месяц, сом (по полису ЭПП от 19.11.2026)
export const SOCIAL_PAID_IDX = 2026 * 12 + 11;   // оплачено по декабрь 2026 включительно (1257 сом, 16.12.2026)
export const SOCIAL_PAID_UNTIL = Date.UTC(2027, 0, 1) - TZ;   // ноябрь 2026 уже оплачен (1257 сом, 19.11.2026): откладывать на Соцфонд начинаем с декабря
const socialOf = ws => (ws + 3 * DAY < SOCIAL_PAID_UNTIL ? 0 : SOCIAL_WEEK);
export const SOCIAL_WEEK = Math.round(SOCIAL_MONTH * 12 / 52); // недельная доля взноса
export const MIN_BALANCE_USD = 116;    // не опускаем баланс FazerCards ниже (запас на ~4 дня)
export const MIN_DEPOSIT_USD = 50;     // меньше не пополняем: комиссия 1 USDT съест слишком много
const SEND_DOW = 1, SEND_HOUR = 14;    // понедельник 14:00 по Бишкеку (итоги прошедшей недели)

const fmt = n => Math.round(n).toLocaleString('ru-RU').replace(/ /g, ' ');
const pad = n => String(n).padStart(2, '0');

// Доход проектов, которые принимают оплату через тот же Finik, но живут вне этой базы (Тойго, Clip4K): вносим вручную из уведомлений бота
const OTHER_INCOME = [
  { d: '2026-11-06', p: 'Тойго', a: 100 }, { d: '2026-11-08', p: 'Тойго', a: 150 }, { d: '2026-11-14', p: 'Тойго', a: 150 }, { d: '2026-11-18', p: 'Тойго', a: 150 },
  { d: '2026-11-10', p: 'Clip4K', a: 200 },
].map(x => { const [Y, M, D] = x.d.split('-').map(Number); return { ts: Date.UTC(Y, M - 1, D, 12) - TZ, p: x.p, a: x.a }; });

// База налога = всё, что пришло через Finik (как в выписке Finik): оплаты заказов + пополнения баланса + другие проекты.
// Заказы с оплатой с баланса не считаем (иначе деньги посчитаются дважды: при пополнении и при заказе). Возвраты не вычитаем: платим 2% с полной суммы, чтобы не собирать документы.
async function taxBase(env, from, to) {
  const lo = Math.max(from, FIN_START_MS);
  const o = await env.DB.prepare(`SELECT COALESCE(SUM(price_kgs),0) AS s FROM orders WHERE method = 'Finik' AND status IN ('delivered','balance','refunded','refund_due') AND created_at >= ? AND created_at < ?`).bind(lo, to).first();
  let t = { s: 0 }; try { t = await env.DB.prepare(`SELECT COALESCE(SUM(amount),0) AS s FROM wallet_topups WHERE status = 'paid' AND created_at >= ? AND created_at < ?`).bind(lo, to).first() || t; } catch (e) { /* таблицы пополнений ещё нет */ }
  const other = OTHER_INCOME.filter(x => x.ts >= lo && x.ts < to).reduce((a, x) => a + x.a, 0);
  const orders = Math.round(o.s), topups = Math.round(t.s);
  return { orders, topups, other, base: orders + topups + other };
}

let refundCol = false;
async function sums(env, from, to) {
  if (!refundCol) { try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN refund_kgs INTEGER NOT NULL DEFAULT 0').run(); } catch (e) { /* колонка уже есть */ }
    try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN fee_kgs REAL NOT NULL DEFAULT 0').run(); } catch (e) { /* колонка уже есть */ } refundCol = true; }
  // промо-заказы (method = 'promo', бесплатные Weekly Pass) не входят в выручку и прибыль: их расход считается отдельно
  const NP = "COALESCE(method,'') != 'promo'";
  const r = await env.DB.prepare(
    `SELECT COALESCE(SUM(CASE WHEN ${NP} THEN 1 ELSE 0 END),0) AS n,
            COALESCE(SUM(CASE WHEN ${NP} THEN price_kgs - refund_kgs ELSE 0 END),0) AS rev,
            COALESCE(SUM(CASE WHEN ${NP} THEN price_kgs ELSE 0 END),0) AS gross,
            COALESCE(SUM(CASE WHEN ${NP} THEN refund_kgs ELSE 0 END),0) AS refunds,
            COALESCE(SUM(CASE WHEN ${NP} THEN cost_usd ELSE 0 END),0) AS cost_usd,
            COALESCE(SUM(CASE WHEN ${NP} THEN fee_kgs ELSE 0 END),0) AS fee,
            COALESCE(SUM(CASE WHEN ${NP} AND cost_usd > 0 THEN price_kgs - refund_kgs - fee_kgs - cost_usd * ? ELSE 0 END),0) AS profit,
            COALESCE(SUM(CASE WHEN ${NP} AND NOT cost_usd > 0 THEN 1 ELSE 0 END),0) AS nocost,
            COALESCE(SUM(CASE WHEN ${NP} THEN 0 ELSE 1 END),0) AS promo_n,
            COALESCE(SUM(CASE WHEN ${NP} THEN 0 ELSE cost_usd END),0) AS promo_usd
       FROM orders WHERE status = 'delivered' AND ${FIN_WHERE}
        AND COALESCE(NULLIF(finished_at,0), created_at) >= ? AND COALESCE(NULLIF(finished_at,0), created_at) < ?`
  ).bind(USD_KGS, from, to).first();
  const s = r || { n: 0, rev: 0, gross: 0, refunds: 0, fee: 0, cost_usd: 0, profit: 0, nocost: 0, promo_n: 0, promo_usd: 0 };
  return { n: s.n, rev: Math.round(s.rev), gross: Math.round(s.gross), refunds: Math.round(s.refunds), fee: Math.round(s.fee), cost: Math.round(s.cost_usd * USD_KGS), cost_usd: Number(s.cost_usd.toFixed(2)), profit: Math.round(s.profit), nocost: s.nocost,
    promo_n: s.promo_n, promo_cost: Math.round(s.promo_usd * USD_KGS), promo_usd: Number(s.promo_usd.toFixed(2)) };
}

// План на неделю по её сумме: сколько перевести на «карту-сейф» (Simbank), сколько оставить, сколько USDT докупить
function plan(week, balanceUsd) {
  const reserve = Math.round(week.rev * RESERVE_PCT);
  const profitSafe = Math.max(0, week.profit - reserve - (week.promo_cost || 0));   // расход на промо вычитаем: деньги реально потрачены
  const tax = taxOf(week.base != null ? week.base : week.rev, Date.now()), social = week.social != null ? week.social : SOCIAL_WEEK;   // налог и Соцфонд откладываем на сейф вместе с прибылью
  const toSafe = Math.max(profitSafe, tax + social);                  // налоги обязательны, даже если прибыли не хватает
  const free = Math.max(0, profitSafe - tax - social);                // прибыль, которую можно тратить
  const weeklySpend = week.cost_usd;                                 // расход на поставщика за неделю, USD
  const need = weeklySpend + MIN_BALANCE_USD - (balanceUsd == null ? 0 : balanceUsd);
  let buyUsd = 0;
  if (balanceUsd != null && need > 0) buyUsd = Math.max(MIN_DEPOSIT_USD, Math.ceil(need / 10) * 10);
  return {
    reserve, promo_cost: week.promo_cost || 0, to_safe: toSafe, tax, social, free, short: Math.max(0, tax + social - profitSafe),
    keep: Math.max(0, week.rev - toSafe),                            // остаётся на картах приёма (закупка + резерв)
    weekly_spend_usd: Number(weeklySpend.toFixed(2)),
    buy_usd: buyUsd, buy_kgs: Math.round(buyUsd * USD_KGS),
    days_left: weeklySpend > 0 && balanceUsd != null ? Number((balanceUsd / (weeklySpend / 7)).toFixed(1)) : null,
  };
}

export async function financeSummary(env, nowMs = Date.now()) {
  const local = new Date(nowMs + TZ);
  const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
  const dayStart = Date.UTC(y, m, d) - TZ, dayEnd = dayStart + DAY;
  const dow = (local.getUTCDay() + 6) % 7;                           // 0 = понедельник
  const weekStart = dayStart - dow * DAY, lastWeekStart = weekStart - 7 * DAY;
  const monthStart = Date.UTC(y, m, 1) - TZ;
  let balance = null; try { balance = await fzGetBalance(env); } catch (e) { /* баланс недоступен */ }
  const quarterStart = TAX_FROM;   // налоговый период: с 5 ноября 2026, дня подключения Finik (первый платёж до 20 января 2027)
  const [today, thisWeek, lastWeek, month, all, r7, quarter, qBase, wBase, lwBase] = await Promise.all([
    sums(env, dayStart, dayEnd), sums(env, weekStart, dayEnd), sums(env, lastWeekStart, weekStart),
    sums(env, monthStart, dayEnd), sums(env, 0, dayEnd), sums(env, dayEnd - 7 * DAY, dayEnd), sums(env, quarterStart, dayEnd),
    taxBase(env, quarterStart, dayEnd), taxBase(env, weekStart, dayEnd), taxBase(env, lastWeekStart, weekStart),
  ]);
  // ближайший взнос в Соцфонд: ноябрь 2026 оплачен, дальше каждый месяц до 20 числа
  const nextIdx = Math.max(SOCIAL_PAID_IDX + 1, y * 12 + m + (d > 20 ? 1 : 0));
  const socNext = { amount: SOCIAL_MONTH, month: nextIdx % 12, year: Math.floor(nextIdx / 12), due: `20.${pad(nextIdx % 12 + 1)}.${Math.floor(nextIdx / 12)}` };
  // прозрачная таблица по неделям (с понедельника): выручка, комиссия Finik, закупка, налог, Соцфонд, чистая прибыль
  const startLocal = new Date(FIN_START_MS + TZ), sdow = (startLocal.getUTCDay() + 6) % 7;
  const firstWeek = Date.UTC(startLocal.getUTCFullYear(), startLocal.getUTCMonth(), startLocal.getUTCDate()) - TZ - sdow * DAY;
  const weeks = [];
  for (let ws = weekStart, i = 0; ws >= firstWeek && i < 12; ws -= 7 * DAY, i++) {
    const w = await sums(env, ws, Math.min(ws + 7 * DAY, dayEnd));
    const tb = await taxBase(env, ws, Math.min(ws + 7 * DAY, dayEnd));
    const tax = taxOf(tb.base, ws), social = socialOf(ws);
    weeks.push({ from: ws + TZ, base: tb.base, n: w.n, rev: w.rev, fee: w.fee, cost: w.cost, promo: w.promo_cost, tax, social, profit: w.profit, net: w.profit - w.promo_cost - tax - social, current: ws === weekStart });
  }
  const spend7 = r7.cost_usd + r7.promo_usd;                                        // реальный темп расхода: последние 7 дней
  return {
    rate: USD_KGS, balance_usd: balance, balance_kgs: balance == null ? null : Math.round(balance * USD_KGS),
    spend_per_day_usd: Number((spend7 / 7).toFixed(2)), days_left: spend7 > 0 && balance != null ? Number((balance / (spend7 / 7)).toFixed(1)) : null,
    weeks, today, week: thisWeek, last_week: lastWeek, month, all,
    quarter: { ...quarter, finik: qBase, tax: taxOf(qBase.base, Date.now()), period: '5 ноября 2026 – январь 2027', due: '20.01.2027', social_paid: { amount: 1257, month: 'декабрь 2026', date: '16.12.2026' }, social_next: socNext },
    plan_week: plan({ ...thisWeek, base: wBase.base, social: socialOf(weekStart), cost_usd: Math.max(thisWeek.cost_usd + thisWeek.promo_usd, spend7) }, balance),
    plan_last: plan({ ...lastWeek, base: lwBase.base, social: socialOf(lastWeekStart), cost_usd: Math.max(lastWeek.cost_usd + lastWeek.promo_usd, spend7) }, balance),
    constants: { tax_pct: Date.now() < TAX_FROM ? 0 : TAX_PCT, social_month: SOCIAL_MONTH, reserve_pct: RESERVE_PCT, min_balance_usd: MIN_BALANCE_USD, min_deposit_usd: MIN_DEPOSIT_USD },
  };
}

export function weeklyText(f) {
  const w = f.last_week, p = f.plan_last;   // в понедельник отчёт за только что закончившуюся неделю
  let t = `💰 Итоги прошлой недели\n\nВыдано заказов: ${w.n}\nВыручка: ${fmt(w.rev)} сом\nСебестоимость: ${fmt(w.cost)} сом\nПрибыль: ${w.profit >= 0 ? '' : '−'}${fmt(Math.abs(w.profit))} сом` + (w.promo_n ? `\nПромо (бесплатные Weekly Pass): ${w.promo_n} шт, расход ${fmt(w.promo_cost)} сом (в прибыль не входит)` : '');
  t += `\n\n📤 Что перевести сейчас\n• На карту-сейф (Simbank): ${fmt(p.to_safe)} сом, из них:\n   – налог 2%: ${fmt(p.tax)} сом (не тратить до оплаты)\n   – Соцфонд: ${fmt(p.social)} сом (не тратить)\n   – свободная прибыль: ${fmt(p.free)} сом (после резерва ${fmt(p.reserve)} сом${p.promo_cost ? ' и промо ' + fmt(p.promo_cost) + ' сом' : ''})${p.short ? '\n   ⚠️ Прибыли не хватило на налоги, не хватает ' + fmt(p.short) + ' сом из оборота' : ''}\n• На картах приёма (Mbank, O!Банк) оставьте остальное: это оборотные деньги на закупку`;
  if (f.balance_usd != null) {
    t += `\n\n🏦 FazerCards: баланс $${f.balance_usd.toFixed(2)} (≈ ${fmt(f.balance_kgs)} сом)`;
    if (f.days_left != null) t += `, хватит примерно на ${f.days_left} дн.`;
    t += p.buy_usd > 0 ? `\n• Докупите USDT на $${p.buy_usd} (≈ ${fmt(p.buy_kgs)} сом) одним платежом: комиссия сети 1 USDT одна` : '\n• Пополнять пока не нужно';
  }
  const q = f.quarter; if (q) t += `\n\n🧾 Налог за ${q.period}: ${fmt(q.tax)} сом (2% с поступлений Finik ${fmt(q.finik.base)} сом: заказы ${fmt(q.finik.orders)} + пополнения ${fmt(q.finik.topups)} + Тойго/Clip4K ${fmt(q.finik.other)}; возвраты не вычитаем). Срок: до ${q.due}. Соцфонд: ноябрь оплачен, следующий взнос ${fmt(q.social_next.amount)} сом до ${q.social_next.due}. Деньги должны лежать на сейфе.`;
  if (w.nocost) t += `\n\n(у ${w.nocost} заказ(ов) нет себестоимости: они не входят в прибыль)`;
  return t;
}

// Из cron каждую минуту: недельный план в Telegram — понедельник после 14:00 по Бишкеку, один раз за неделю
export async function maybeSendWeekly(env, nowMs = Date.now()) {
  const local = new Date(nowMs + TZ);
  if (local.getUTCDay() !== SEND_DOW || local.getUTCHours() < SEND_HOUR) return;
  const key = `${local.getUTCFullYear()}-${pad(local.getUTCMonth() + 1)}-${pad(local.getUTCDate())}`;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)').run();
  const r = await env.DB.prepare("SELECT v FROM meta WHERE k = 'finance_week_sent'").first();
  if (r && r.v === key) return;
  await env.DB.prepare("INSERT INTO meta (k,v) VALUES ('finance_week_sent', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(key).run();
  await notify(env, weeklyText(await financeSummary(env, nowMs)));
}

// Напоминания о взносах и налоге (из cron каждую минуту, шлём в 10:00 по Бишкеку, каждое напоминание один раз):
// • Соцфонд: 13, 19 и 20 числа каждого месяца, взнос SOCIAL_MONTH сом до 20 числа;
// • налог: первый период ноябрь 2026 – январь 2027 (напоминания 10, 15, 18 января, срок до 20 января); дальше по кварталам.
export async function maybeRemindTaxes(env, nowMs = Date.now()) {
  const local = new Date(nowMs + TZ);
  if (local.getUTCHours() < 10) return;
  const y = local.getUTCFullYear(), m = local.getUTCMonth(), d = local.getUTCDate();
  const todo = [];
  if ([13, 19, 20].includes(d) && y * 12 + m > SOCIAL_PAID_IDX) todo.push({ k: `soc-${y}-${pad(m + 1)}-${d}`, t: `🧾 Соцфонд: взнос ${fmt(SOCIAL_MONTH)} сом нужно оплатить до 20 числа${d === 20 ? ' (сегодня последний день)' : d === 19 ? ' (завтра последний день)' : ''}.` });
  if (y === 2027 && m === 0 && [10, 15, 18].includes(d)) {   // первый налоговый период: ноябрь 2026 – январь 2027, срок до 20 января
    const q = await sums(env, TAX_FROM, nowMs), tax = Math.round(Math.max(0, q.rev) * TAX_PCT);
    todo.push({ k: `tax-first-${d}`, t: `🧾 Налог за ноябрь–январь: ${fmt(tax)} сом (2% с выручки ${fmt(q.rev)} сом, возвраты уже вычтены). Оплатить и сдать документы до 20 января. Выгрузку и справку возвратов можно подготовить через Claude.` });
  }
  if (m % 3 === 0 && [1, 10, 18].includes(d)) {
    const qStart = Date.UTC(m === 0 ? y - 1 : y, m === 0 ? 9 : m - 3, 1) - TZ, qEnd = Date.UTC(y, m, 1) - TZ;
    if (qStart >= TAX_FROM) {
      const q = await sums(env, qStart, qEnd), tax = Math.round(Math.max(0, q.rev) * TAX_PCT);
      todo.push({ k: `tax-${y}-${pad(m + 1)}-${d}`, t: `🧾 Налог за прошедший квартал: ${fmt(tax)} сом (2% с выручки ${fmt(q.rev)} сом). Срок оплаты уточните в налоговой, деньги отложены на карте-сейфе.` });
    }
  }
  if (!todo.length) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)').run();
  for (const x of todo) {
    const key = 'remind_' + x.k;
    const r = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(key).first();
    if (r) continue;
    await env.DB.prepare('INSERT OR IGNORE INTO meta (k,v) VALUES (?, ?)').bind(key, '1').run();
    await notify(env, x.t);
  }
}
