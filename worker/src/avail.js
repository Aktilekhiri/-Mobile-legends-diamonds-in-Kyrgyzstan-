// Автопроверка наличия паков у FazerCards. Раз в 15 минут (из cron) сверяем каталог поставщика с нашим.
// Пак, которого нет у поставщика два раза подряд, скрывается на сайте и перестаёт приниматься в заказ; вернулся — включается сам.
// Состояние хранится в таблице meta: avail_off (отключённые), avail_miss (счётчики пропаж), avail_forced (ручное «вернуть», 24 ч), avail_tpl (рабочий путь API), avail_cur (курсор).
import { CATALOGS, OFF_PKGS, USD_KGS, saveCosts, catEntry, STARS_PRICE, STARS_MIN, STARS_MAX } from './catalog.js';
import { SHOP } from './shop_data.js';
import { fzCategoryOf, fzTypeOf, fzListOffers } from './fazercards.js';
import { notify } from './notify.js';

const MISS_TO_OFF = 2;               // сколько проверок подряд пак должен отсутствовать
const FORCE_MS = 24 * 3600 * 1000;
const PRIORITY = ['global', 'russia', 'freefire', 'roblox', 'tgstars'];
const COST_DRIFT = 0.03;             // цена у FazerCards отличается от себестоимости в секрете больше чем на 3% — сообщаем
const PER_RUN = 8;
// Автоцена (с 31.12.2026): обычная цена пакета лежит в index.html. Если закупка выросла и прибыль стала меньше 5%, цена сама
// поднимается до формулы price5. Закупка упала: ждём 3 дня и возвращаем обычную (ниже обычной сами не опускаемся, скидки решает владелец).
// Состояние: meta auto_price { 'регион|пак': [цена, закупка $, с какого времени закупка дешёвая (0 = ещё дорогая)] }.
const MIN_MARGIN = 0.05, HOLD_MS = 3 * 86400000;
const price5 = c => Math.ceil(Math.max(c * USD_KGS * 1.15, (c * USD_KGS + 15) / 0.98) / 5) * 5;
const profitOf = (kgs, usd) => kgs * 0.98 - usd * USD_KGS;   // минус комиссия Finik 2%
export function nextAuto(cur, kgs, live, now) {
  if (cur && cur[0] <= kgs) cur = null;                       // обычную цену подняли в index.html: надбавка больше не нужна
  const need = p => profitOf(p, live) < p * MIN_MARGIN ? Math.max(price5(live), kgs) : p;
  const want = need(kgs), have = cur ? cur[0] : kgs;
  if (want > have) return profitOf(have, live) < have * MIN_MARGIN ? [want, live, 0] : cur;   // дороже: сразу
  if (!cur || want === have) return cur ? [have, live, 0] : null;
  const since = cur[2] || now;                                // дешевле: только если держится 3 дня
  if (now - since < HOLD_MS) return [have, live, since];
  return want > kgs ? [want, live, 0] : null;
}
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

let autoCache = null, autoAt = 0;
// поднятые цены (кэш 60 с)
export async function getAuto(env) {
  if (!autoCache || Date.now() - autoAt > 60000) { autoCache = await getJson(env, 'auto_price'); autoAt = Date.now(); }
  return autoCache;
}
async function saveAuto(env, m) { await setMeta(env, 'auto_price', JSON.stringify(m)); autoCache = m; autoAt = Date.now(); }
// игра из каталога с действующими ценами (перед вызовом нужен getAuto)
export function withAuto(g) {
  if (!g || !autoCache) return g;
  return { ...g, packs: g.packs.map(p => { const e = autoCache[g.id + '|' + p.k]; return e && e[0] > p.p ? { ...p, p: e[0] } : p; }) };
}
// Telegram Stars: любое количество от 50 до 10 000 (как на сайте); перед вызовом нужен getAuto
export const starsRate = () => Math.max(STARS_PRICE, ((autoCache || {})['tgstars|50'] || [0])[0] / 50);
export function starPack(q) {
  q = Number(q);
  return Number.isInteger(q) && q >= STARS_MIN && q <= STARS_MAX ? { k: String(q), l: q + ' звёзд', p: Math.ceil(q * starsRate() / 5) * 5, t: q } : null;
}
// «хочу 55 звёзд» → 55; вопросы («когда придут 55 звёзд?») не трогаем
export function starsAsk(t) {
  t = String(t || '');
  if (/\?|не (приш|получ|дош)|^\s*(где|когда|почему|сколько|как)(\s|$)|статус|возврат|верн|dk-?\d/i.test(t)) return 0;
  const m = t.match(/(?:^|\s)(\d[\d ]{0,6}\d)\s*(?:зв[её]зд|stars|⭐)/i) || t.match(/(?:^|\s)(?:зв[её]зд\S{0,3}|stars)\s+(\d{2,5})(?!\d)/i);
  return m ? Number(m[1].replace(/ /g, '')) : 0;
}
// журнал дня для вечернего отчёта: p = закупка [утром, сейчас], s = пакеты, которые пропали или вернулись
async function dayLog(env, drift, states) {
  if (!drift.length && !states.length) return;
  const d = await getJson(env, 'price_day'); d.p = d.p || {}; d.s = d.s || {};
  for (const x of drift) d.p[x.ck] = [d.p[x.ck] ? d.p[x.ck][0] : x.was, x.live, x.kgs];
  for (const [k, v] of states) d.s[k] = v;
  await setMeta(env, 'price_day', JSON.stringify(d));
}
export async function takeDayLog(env) {
  const d = await getJson(env, 'price_day'), auto = await getAuto(env);
  await setMeta(env, 'price_day', '{}');
  const rows = Object.entries(d.p || {}).filter(([, v]) => Math.abs(v[1] / v[0] - 1) > COST_DRIFT).map(([k, v]) => {
    const kgs = Math.max(v[2], auto[k] ? auto[k][0] : 0), pct = Math.round((v[1] / v[0] - 1) * 100);
    return [Math.abs(pct) + (kgs > v[2] ? 1e6 : 0), `${kgs > v[2] ? '⬆️ ' : ''}${k.replace('|', ': ')}: закупка $${v[0]} → $${v[1]} (${pct > 0 ? '+' : ''}${pct}%), цена ${kgs > v[2] ? v[2] + ' → ' + kgs : kgs} сом, прибыль ${Math.round(profitOf(kgs, v[1]))}`];
  }).sort((a, b) => b[0] - a[0]).map(r => r[1]);
  const st = Object.entries(d.s || {}), names = v => st.filter(x => x[1] === v).map(x => x[0]);
  const cut = (a, n) => a.slice(0, n).join('\n') + (a.length > n ? `\n… и ещё ${a.length - n}` : '');
  const out = [];
  if (rows.length) out.push('💲 Цены поставщика за день (⬆️ = цена на сайте поднята сама):\n' + cut(rows, 20));
  if (names('off').length) out.push('⛔ Пропали у поставщика, на сайте скрыты:\n' + cut(names('off'), 15));
  if (names('on').length) out.push('✅ Снова в продаже:\n' + cut(names('on'), 15));
  return out.join('\n\n');
}
// Последняя проверка перед закупкой: сколько заказ стоит у поставщика прямо сейчас. Не удалось узнать: берём записанную себестоимость.
export async function lossNow(env, o) {
  const offers = String(o.offer_id || '').split('|').filter(Boolean), stars = o.region === 'tgstars';
  const e = catEntry(o.region, o.pkg), known = e && e.cost > 0 && e.offer ? e.cost * offers.length / String(e.offer).split('|').length : Number(o.cost_usd) || 0;
  let live = 0;
  try {
    const type = fzTypeOf(o.region), idx = (await getJson(env, 'avail_tpl2'))[type];
    if (Number.isInteger(idx)) {
      const { prices } = await Promise.race([fzListOffers(env, type, fzCategoryOf(o.region), idx), new Promise((_, no) => setTimeout(() => no(new Error('долго')), 7000))]);
      const base = stars && prices.get(String(CATALOGS.tgstars['50'].offer));
      const list = offers.map(x => prices.get(x) || (base ? base / 50 * Number(x) : 0));
      if (list.length && list.every(x => x > 0)) live = Math.round(list.reduce((a, b) => a + b, 0) * 10000) / 10000;
    }
  } catch (err) { /* поставщик не ответил: решаем по записанной цене */ }
  const cost = live || known;
  if (!(cost > 0) || profitOf(o.price_kgs, cost) >= 0) return 0;
  // заодно сразу поднимаем цену, чтобы следующий клиент видел новую
  try {
    const p = ((SHOP.find(g => g.id === o.region) || { packs: [] }).packs.find(x => x.k === o.pkg));
    const qty = e && e.offer ? offers.length / String(e.offer).split('|').length : 1;
    if (p && live) { const m = { ...(await getJson(env, 'auto_price')) }, ck = o.region + '|' + o.pkg, n = nextAuto(m[ck], p.p, live / qty, Date.now()); if (n) { m[ck] = n; await saveAuto(env, m); } }
  } catch (err) { /* поднимет автопроверка */ }
  return cost;
}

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
  const states = [];
  const warned = await getJson(env, 'cost_warn'), drift = [], jumps = [];
  const auto = { ...(await getJson(env, 'auto_price')) };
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
          states.push([p.key, 'off']);
        }
      } else {
        if (miss[p.key]) delete miss[p.key];
        if (off[p.key] && off[p.key].reason === 'нет у FazerCards') { delete off[p.key]; report.back.push(p.key); states.push([p.key, 'on']); }
      }
    }
    // сверка себестоимости: цена у FazerCards против секрета CATALOG_COSTS*
    for (const p of c.packs) {
      if (!(p.cost > 0) || !res.prices || absentKeys.has(p.key) || !p.offers.every(o => res.prices.has(o))) continue;
      const live = Math.round(p.offers.reduce((a, o) => a + res.prices.get(o), 0) * 10000) / 10000;
      const r = live / p.cost;
      if (p.kgs > 0 && r >= 0.5) { const n = nextAuto(auto[p.ck], p.kgs, live, now); if (n) auto[p.ck] = n; else delete auto[p.ck]; }
      if (r < 0.5 || r > 2) {   // неправдоподобно: себестоимость сами не меняем, но и не молчим
        if (!force && warned['x|' + p.ck] !== live) { warned['x|' + p.ck] = live; jumps.push(`⚠️ ${p.key}: у FazerCards $${live}, у нас записано $${p.cost}${auto[p.ck] ? `, цену на сайте поднял до ${auto[p.ck][0]} сом` : ''}`); }
        continue;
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
    const cost = fresh.get(p.ck) || p.cost, kgs = Math.max(p.kgs, auto[p.ck] ? auto[p.ck][0] : 0), profit = Math.round(profitOf(kgs, cost));
    if (cost > 0 && kgs > 0 && !off[p.key] && !off[c.key + ':*'] && profit < Math.floor(kgs * MIN_MARGIN)) low.push([p.key, kgs, cost, profit, price5(cost)]);
  }
  await setMeta(env, 'price_low', JSON.stringify(low));
  if (jumps.length) await notify(env, ('Цена поставщика отличается от нашей больше чем в 2 раза. Перешлите это Клоду, пусть проверит:\n' + jumps.join('\n')).slice(0, 3500));
  await saveAuto(env, auto);
  await dayLog(env, drift, states);   // в течение дня молчим, всё уходит одним списком с вечерним отчётом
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
