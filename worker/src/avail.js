// Автопроверка наличия паков у FazerCards. Раз в 15 минут (из cron) сверяем каталог поставщика с нашим.
// Пак, которого нет у поставщика два раза подряд, скрывается на сайте и перестаёт приниматься в заказ; вернулся — включается сам.
// Состояние хранится в таблице meta: avail_off (отключённые), avail_miss (счётчики пропаж), avail_forced (ручное «вернуть», 24 ч), avail_tpl (рабочий путь API), avail_cur (курсор).
import { CATALOGS, OFF_PKGS, USD_KGS, saveCosts } from './catalog.js';
import { SHOP } from './shop_data.js';
import { fzCategoryOf, fzTypeOf, fzListOffers } from './fazercards.js';
import { notify } from './notify.js';

const MISS_TO_OFF = 2;               // сколько проверок подряд пак должен отсутствовать
const FORCE_MS = 24 * 3600 * 1000;
const PRIORITY = ['global', 'russia', 'freefire', 'roblox', 'tgstars'];
const COST_DRIFT = 0.03;             // цена у FazerCards отличается от себестоимости в секрете больше чем на 3% — сообщаем
const PER_RUN = 8;
// Временная акция «вслед за поставщиком» до 7 декабря 00:00 (Бишкек): если FazerCards снизил цену пака больше чем на 3%
// (от себестоимости на момент начала акции, meta promo_base), на сайте и в боте цена ниже на тот же процент (не ниже формулы).
// Поставщик вернул цену — скидка снимается сама. После SUP_SALE_UNTIL акции нет. Состояние: meta promo { 'region|пак': [цена, себестоимость $] }.
export const SUP_SALE_UNTIL = Date.UTC(2026, 11, 6, 18);
const price5 = c => Math.ceil(Math.max(c * USD_KGS * 1.15, (c * USD_KGS + 15) / 0.98) / 5) * 5;                   // остальные категории проверяем по кругу, чтобы не упереться в лимит запросов Workers
let ready = false;

async function getMeta(env, k) {
  if (!ready) { await env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)').run(); ready = true; }
  const r = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first();
  return r ? r.v : null;
}
async function setMeta(env, k, v) {
  await env.DB.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v)).run();
}
async function getJson(env, k) { try { const v = JSON.parse((await getMeta(env, k)) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { return {}; } }

let promoCache = null, promoAt = 0;
// активные скидки акции (кэш 60 с); после окончания акции пусто
export async function getPromo(env) {
  if (Date.now() >= SUP_SALE_UNTIL) return {};
  if (!promoCache || Date.now() - promoAt > 60000) { promoCache = await getJson(env, 'promo'); promoAt = Date.now(); }
  return promoCache;
}
export function promoNow() { return Date.now() < SUP_SALE_UNTIL && promoCache ? promoCache : {}; }

export async function getOffMap(env) { try { return await getJson(env, 'avail_off'); } catch (e) { return {}; } }
export async function offKeys(env) { return [...OFF_PKGS, ...Object.keys(await getOffMap(env))]; }
export async function isPkgOff(env, key) { const off = await offKeys(env); return off.includes(key) || off.includes(key.split(':')[0] + ':*'); }
// Вся игра выключена вручную: ключ «игра:*» в meta avail_off (автопроверка его не трогает, снимать тоже вручную)
export const GAME_OFF_TEXT = 'Временно недоступно: сбой у поставщика. Попробуйте через несколько часов.';
export async function isGameOff(env, id) { return (await offKeys(env)).includes(id + ':*'); }

// Отключить пак сразу (например, FazerCards ответил «No matching offer» при заказе)
export async function markPkgOff(env, key, reason) {
  const off = await getOffMap(env);
  if (off[key]) return false;
  off[key] = { since: Date.now(), reason: String(reason || '').slice(0, 120) };
  await setMeta(env, 'avail_off', JSON.stringify(off));
  await notify(env, `⛔ Пак ${key} отключён на сайте: ${reason}. Вернуть: напишите Клоду.`);
  return true;
}

// Что мониторим: только то, что реально продаётся на сайте (SHOP), сгруппировано по категориям FazerCards
function plan(env) {
  const byCat = new Map();
  for (const g of SHOP) {
    const cat = CATALOGS[g.id]; const category = fzCategoryOf(g.id);
    if (!cat || !category) continue;
    for (const p of g.packs) {
      const e = cat[p.k]; if (!e || !e.offer) continue;
      if (!byCat.has(category)) byCat.set(category, { key: g.id, category, type: fzTypeOf(g.id), packs: [] });
      byCat.get(category).packs.push({ key: g.id + ':' + p.k, ck: g.id + '|' + p.k, offers: String(e.offer).split('|'), cost: Number(e.cost) || 0, kgs: Number(p.p) || 0 });
    }
  }
  return byCat;
}

// force=true — проверить все категории (кнопка в админке). Возвращает отчёт.
export async function syncAvailability(env, { force = false, now = Date.now() } = {}) {
  // avail_fast в meta (время в мс): до этого момента проверяем каждую минуту, весь каталог проходит примерно за 10 минут
  if (!force && new Date(now).getUTCMinutes() % 15 !== 0 && !((Number(await getMeta(env, 'avail_fast')) || 0) > now)) return null;
  const report = { checked: 0, failed: [], off: [], back: [], glitch: [], drift: [] };
  const byCat = plan(env);
  const all = [...byCat.values()];
  let pick = all;
  if (!force) {
    const pri = all.filter(c => PRIORITY.includes(c.key));
    const rest = all.filter(c => !PRIORITY.includes(c.key));
    const cur = Number(await getMeta(env, 'avail_cur')) || 0;
    const take = []; for (let i = 0; i < Math.min(PER_RUN, rest.length); i++) take.push(rest[(cur + i) % rest.length]);
    await setMeta(env, 'avail_cur', rest.length ? (cur + PER_RUN) % rest.length : 0);
    pick = [...pri, ...take];
  }
  const tpls = await getJson(env, 'avail_tpl2'); // рабочий путь отдельно для topups и giftcards
  const dead = new Set(); // тип, для которого поиск пути в этом запуске уже не удался: не повторяем (лимит запросов Workers)
  const off = await getJson(env, 'avail_off'), miss = await getJson(env, 'avail_miss'), forced = await getJson(env, 'avail_forced');
  const msgs = [];
  const warned = await getJson(env, 'cost_warn'), drift = [], jumps = [];
  const sale = now < SUP_SALE_UNTIL, promo = sale ? await getJson(env, 'promo') : {}, base = sale ? await getJson(env, 'promo_base') : {}, promoMsgs = [];
  for (const c of pick) {
    let res;
    const known = Number.isInteger(tpls[c.type]) ? tpls[c.type] : -1;
    if (known < 0 && dead.has(c.type)) { report.failed.push(c.category + ': путь к списку офферов не найден'); continue; }
    try { res = await fzListOffers(env, c.type, c.category, known); } catch (e) { if (known < 0) dead.add(c.type); report.failed.push(String(e.message || e).slice(0, 1000)); continue; }
    if (res.tplIdx !== known) { tpls[c.type] = res.tplIdx; await setMeta(env, 'avail_tpl2', JSON.stringify(tpls)); }
    report.checked++;
    const absent = c.packs.filter(p => !p.offers.every(o => res.ids.has(o)));
    // пропали все: сбой чтения или поставщик сменил пакеты. Если пропала часть, работаем как обычно (отключаем после нескольких проверок подряд)
    if (c.packs.length >= 5 && absent.length === c.packs.length) { report.glitch.push(c.category + ' (' + absent.length + '/' + c.packs.length + ')'); continue; }
    const absentKeys = new Set(absent.map(p => p.key));
    for (const p of c.packs) {
      if (absentKeys.has(p.key)) {
        miss[p.key] = (miss[p.key] || 0) + 1;
        if (miss[p.key] >= MISS_TO_OFF && !off[p.key] && !(forced[p.key] && now - forced[p.key] < FORCE_MS)) {
          off[p.key] = { since: now, reason: 'нет у FazerCards' }; report.off.push(p.key);
          msgs.push(`⛔ ${p.key}: пака больше нет у FazerCards, на сайте отключён.`);
        }
      } else {
        if (miss[p.key]) delete miss[p.key];
        if (off[p.key] && off[p.key].reason === 'нет у FazerCards') { delete off[p.key]; report.back.push(p.key); msgs.push(`✅ ${p.key}: пак снова есть у FazerCards, на сайте включён.`); }
      }
    }
    // сверка себестоимости: цена у FazerCards против секрета CATALOG_COSTS*
    for (const p of c.packs) {
      if (!(p.cost > 0) || !res.prices || absentKeys.has(p.key) || !p.offers.every(o => res.prices.has(o))) continue;
      const live = Math.round(p.offers.reduce((a, o) => a + res.prices.get(o), 0) * 10000) / 10000;
      const r = live / p.cost;
      if (r < 0.5 || r > 2) {   // неправдоподобно: себестоимость сами не меняем, но и не молчим
        if (!force && warned['x|' + p.ck] !== live) { warned['x|' + p.ck] = live; jumps.push(`⚠️ ${p.key}: у FazerCards $${live}, у нас записано $${p.cost}${p.kgs > 0 && live > p.cost ? ` (на сайте ${p.kgs} сом, возможен убыток)` : ''}`); }
        continue;
      }
      if (sale && p.kgs > 0) {   // акция: скидка, если поставщик подешевел от себестоимости на начало акции
        if (base[p.ck] == null) base[p.ck] = p.cost;
        // скидка на тот же процент, на который подешевел поставщик (кратно 5 вниз), но не ниже формулы
        const np = Math.max(price5(live), Math.floor(p.kgs * live / base[p.ck] / 5) * 5), on = live < base[p.ck] * (1 - COST_DRIFT) && np < p.kgs;
        if (on) { if (!promo[p.ck] || promo[p.ck][0] !== np) promoMsgs.push(`🔥 ${p.key}: ${p.kgs} → ${np} сом (−${Math.round((1 - np / p.kgs) * 100)}%)`); promo[p.ck] = [np, live]; }
        else if (promo[p.ck]) { delete promo[p.ck]; promoMsgs.push(`↩️ ${p.key}: скидка снята, FazerCards вернул цену ($${live}), снова ${p.kgs} сом`); }
      }
      delete warned[p.ck];
      if (Math.abs(r - 1) <= COST_DRIFT) continue;
      const d = { key: p.key, ck: p.ck, was: p.cost, live, kgs: p.kgs };
      report.drift.push(d);
      if (!force) drift.push(d);   // записываем всегда: после записи разница исчезает, повторного сообщения не будет
    }
  }
  for (const k of Object.keys(forced)) if (now - forced[k] > FORCE_MS) delete forced[k];
  await setMeta(env, 'avail_off', JSON.stringify(off)); await setMeta(env, 'avail_miss', JSON.stringify(miss)); await setMeta(env, 'avail_forced', JSON.stringify(forced));
  if (drift.length) {   // себестоимость обновляем сами: пишем в D1 (meta costs_db), секреты вручную больше не нужны
    try { const ch = {}; for (const d of drift) ch[d.ck] = d.live; await saveCosts(env, ch); }
    catch (e) { drift.length = 0; await notify(env, '⚠️ Не удалось записать новую себестоимость в базу: ' + String(e.message || e).slice(0, 300) + '. Повторю при следующей проверке.'); }
  }
  await setMeta(env, 'cost_warn', JSON.stringify(warned));
  // список пакетов в продаже с прибылью меньше 5% (для Клода): [ключ, цена, закупка $, прибыль, цена по формуле]
  const fresh = new Map(drift.map(d => [d.ck, d.live])), low = [];
  for (const c of all) for (const p of c.packs) {
    const cost = fresh.get(p.ck) || p.cost, profit = Math.round(p.kgs * 0.98 - cost * USD_KGS);
    if (cost > 0 && p.kgs > 0 && !off[p.key] && !off[c.key + ':*'] && profit < p.kgs * 0.05) low.push([p.key, p.kgs, cost, profit, price5(cost)]);
  }
  await setMeta(env, 'price_low', JSON.stringify(low));
  if (jumps.length) await notify(env, ('Цена поставщика отличается от нашей больше чем в 2 раза. Сам не меняю, скажите Клоду проверить:\n' + jumps.join('\n')).slice(0, 3500));
  if (sale) { await setMeta(env, 'promo', JSON.stringify(promo)); await setMeta(env, 'promo_base', JSON.stringify(base)); promoCache = promo; promoAt = Date.now(); }
  if (promoMsgs.length && !force) await notify(env, ('Акция вслед за FazerCards (до 7 декабря):\n' + promoMsgs.join('\n')).slice(0, 3500));
  if (msgs.length) await notify(env, msgs.join('\n').slice(0, 3500));
  if (drift.length) await notifyDrift(env, drift);
  if (report.glitch.length && !force) {
    const last = Number(await getMeta(env, 'avail_glitch_at')) || 0;
    if (now - last > 6 * 3600 * 1000) { await setMeta(env, 'avail_glitch_at', now); await notify(env, '⚠️ Проверка каталога: сразу много паков пропало (' + report.glitch.join(', ') + '). Либо сбой чтения, либо поставщик заменил пакеты на новые. Ничего не отключал, перешлите это Клоду.'); }
  }
  if (report.failed.length && report.checked === 0 && !force) {
    const last = Number(await getMeta(env, 'avail_fail_at')) || 0;
    if (now - last > 12 * 3600 * 1000) { await setMeta(env, 'avail_fail_at', now); await notify(env, '⚠️ Не удалось прочитать каталог FazerCards для автопроверки паков: ' + report.failed[0] + '. Откройте админку → Заказы → «Проверить каталог».'); }
  }
  return report;
}

// Ручное «вернуть» из админки: включает пак и 24 часа не даёт автопроверке его снова отключить
export async function adminForceOn(env, key) {
  const off = await getJson(env, 'avail_off'), forced = await getJson(env, 'avail_forced'), miss = await getJson(env, 'avail_miss');
  key = String(key || '').slice(0, 80);
  if (!off[key]) return { error: 'Этот пак не отключён автоматически', status: 404 };
  delete off[key]; delete miss[key]; forced[key] = Date.now();
  await setMeta(env, 'avail_off', JSON.stringify(off)); await setMeta(env, 'avail_forced', JSON.stringify(forced)); await setMeta(env, 'avail_miss', JSON.stringify(miss));
  return { ok: true };
}
export async function adminAvailability(env) {
  const off = await getOffMap(env);
  return { off: Object.entries(off).map(([key, v]) => ({ key, since: v.since, reason: v.reason })), static: OFF_PKGS };
}

// Сообщение о новой себестоимости: что изменилось и какая теперь прибыль (значение уже записано в D1, вручную ничего вставлять не нужно)
async function notifyDrift(env, drift) {
  const profit = (kgs, usd) => Math.round(kgs - usd * USD_KGS - kgs * 0.02); // минус комиссия Finik 2%
  const lines = drift.map(d => {
    const pct = Math.round((d.live / d.was - 1) * 100), now = profit(d.kgs, d.live);
    return `${now < 0 ? '⚠️ В МИНУС ' : ''}${d.key}: было $${d.was}, стало $${d.live} (${pct > 0 ? '+' : ''}${pct}%), прибыль ${profit(d.kgs, d.was)} → ${now} сом`;
  });
  await notify(env, ('💲 FazerCards изменил цены. Себестоимость обновлена автоматически (цены на сайте не менялись):\n' + lines.join('\n')).slice(0, 3500));
}
