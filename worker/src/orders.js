// Заказы: приём с сайта, подтверждение оплаты админом, выдача через FazerCards, возврат.
import { CATALOGS, GAMES, MAX_AUTO_COST_USD, USD_KGS, OFF_PKGS, MLBB_REGIONS, catEntry, starsPrice } from './catalog.js';
import { fzCreateOrder, fzGetOrder, FZ_READY } from './fazercards.js';
import { isPkgOff, isGameOff, GAME_OFF_TEXT, markPkgOff, getAuto, lossNow } from './avail.js';
// Наборы уровня Free Fire покупаются один раз и доступны не каждому игроку: «unavailable» по заказу значит «недоступно этому аккаунту», пак у всех не прячем
const PER_PLAYER_PKG = pkg => /^level_up_package_/.test(String(pkg || ''));
import { notify, notifyPhoto, defer } from './notify.js';
import { isManualDone, chargeDoubleDelivery, debtBlock } from './debts.js';
import { marketHint, COMPETITOR_PRICES } from './competitors.js';
import { sendOrderMail } from './mail.js';
import { tgNotifyOrder, send, esc } from './tgapi.js';
import { ensureOrderLang } from './i18n.js';
import { refundOrderToWallet, credit, ownerForOrder, tellOwner, ownerLabel } from './ledger.js';
import { SHOP } from './shop_data.js';

const clean = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const digits = (v, n) => String(v == null ? '' : v).replace(/\D+/g, '').slice(0, n);
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  let s = 'DK';
  for (const x of b) s += CODE_CHARS[x % CODE_CHARS.length];
  return s;
}
function newSecret() {
  const b = crypto.getRandomValues(new Uint8Array(18));
  let s = '';
  for (const x of b) s += CODE_CHARS[x % CODE_CHARS.length];
  return s;
}
function safeEq(a, b) {
  a = String(a || ''); b = String(b || '');
  if (!a || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
const publicView = o => ({
  id: o.id, status: o.status, pkg_label: o.pkg_label, price_kgs: o.price_kgs, region: o.region,
  created_at: o.created_at, finished_at: o.finished_at,
  price_changed: ['balance', 'refund_due', 'refunded'].includes(o.status) && /\[price\]/.test(o.fail_reason || ''),
  confirmed_at: o.confirmed_at || 0, refund_req: o.refund_req || '', can_balance: !!(o.user_id || o.tg_chat),
  // заказ вернулся, потому что аккаунт другого региона (FazerCards: Region mismatch Player region "PK"): сайт подскажет, какой регион выбрать
  wrong_region: ['balance', 'refunded', 'refund_due', 'cancelled'].includes(o.status) ? ((String(o.fail_reason || '').match(/Player region "([A-Z]{2,6})"/) || [])[1] || '') : '',
});

// Прибыль в скобках: цена − себестоимость по каталогу (USD × курс). Нет себестоимости в каталоге — ничего не пишем.
function profitText(price, cat) {
  if (!cat || !(cat.cost > 0)) return '';
  const p = Math.round(price - cat.cost * USD_KGS);
  return ` (${p >= 0 ? '+' : '−'}${Math.abs(p)} сом прибыль)`;
}

const GAME_TITLE = { oxide: 'Oxide Survival Island', hi3: 'Honkai Impact 3rd (Asia)', supersus: 'Super Sus', minecraft: 'Minecraft (Minecoins)',  standoff2: 'Standoff 2', lol_eu: 'League of Legends RP (EU)', lol_tr: 'League of Legends RP (TR)', whiteout: 'Whiteout Survival', lords: 'Lords Mobile', identityv: 'Identity V', fortnite: 'Fortnite Gift Card (ЕС)',mchess: 'Magic Chess Go Go', deltaforce: 'Delta Force', marvel: 'Marvel Rivals', arena: 'Arena Breakout', bloodstrike: 'Blood Strike', hsr: 'Honkai: Star Rail', zzz: 'Zenless Zone Zero', tgstars: 'Telegram Stars', tgpremium: 'Telegram Premium', pubgcode: 'PUBG Mobile (код UC)', ffcode: 'Free Fire (код алмазов)', mlbbcode: 'Mobile Legends (код алмазов)', gplay_tr: 'Google Play (Турция)', gplay_de: 'Google Play (Германия)', gplay_uk: 'Google Play (Великобритания)', gplay_ae: 'Google Play (ОАЭ)',  roblox: 'Roblox Gift Card', steam: 'Steam Gift Card (СНГ)', discord: 'Discord Nitro', netflix: 'Netflix Gift Card (США)', psn: 'PlayStation Gift Card (США)', gplay: 'Google Play Gift Card (США)', apple_us: 'App Store & iTunes (США)', apple_tr: 'App Store & iTunes (Турция)', apple_ru: 'App Store & iTunes (Россия)', nintendo: 'Nintendo eShop Card (США)', valorant: 'Valorant VP (регион RU)', pubg: 'PUBG Mobile', freefire: 'Free Fire', freefire_pk: 'Free Fire (Пакистан)', freefire_bd: 'Free Fire (Бангладеш)', freefire_mena: 'Free Fire (Ближний Восток)', freefire_eu: 'Free Fire (Европа)', freefire_br: 'Free Fire (Бразилия)', freefire_latam: 'Free Fire (Латинская Америка)', freefire_id: 'Free Fire (Индонезия)', hok: 'Honor of Kings', genshin: 'Genshin Impact', wuwa: 'Wuthering Waves', russia: 'Mobile Legends (Россия)', indonesia: 'Mobile Legends (Индонезия)', turkey: 'Mobile Legends (Турция)', malaysia: 'Mobile Legends (Малайзия)', philippines: 'Mobile Legends (Филиппины)', singapore: 'Mobile Legends (Сингапур)', brazil: 'Mobile Legends (Бразилия)', usa: 'Mobile Legends (США)', global: 'Mobile Legends' };
const gameTitle = region => GAME_TITLE[region] || 'Mobile Legends';

// Карточка заказа для уведомлений владельцу: игра, пакет, ID, сумма и прибыль (с учётом комиссии оплаты, если она известна)
export function orderCard(o) {
  const cat = catEntry(o.region, o.pkg);
  const fee = Number(o.fee_kgs) || 0;
  const cost = Number(o.cost_usd) > 0 ? Number(o.cost_usd) : (cat && cat.cost > 0 ? cat.cost : 0); // реальная себестоимость заказа, если уже известна
  const pr = cost > 0 ? Math.round(o.price_kgs - cost * USD_KGS - fee) : null;
  return `🎮 ${gameTitle(o.region)} · ${o.pkg_label}\nID ${o.player_id}${!o.server_id || o.server_id === '-' ? '' : ' (' + o.server_id + ')'}\n💰 ${o.price_kgs} сом` + (pr === null ? '' : ` · прибыль ${pr >= 0 ? '+' : '−'}${Math.abs(pr)} сом`) + (fee ? ` (комиссия ${fee} сом)` : '');
}

// Кнопки под уведомлением: подтверждение/отказ прямо в Telegram (обрабатывает /api/tg/orders-webhook)
export function adminButtons(o) {
  const row = o.status === 'new' ? [{ text: '✅ Подтвердить и выдать', callback_data: 'ok:' + o.id }, { text: '❌ Отказать', callback_data: 'no:' + o.id }] : o.status === 'manual' ? [{ text: '✅ Выдано вручную', callback_data: 'mn:' + o.id }, { text: '↩️ На баланс', callback_data: 'bm:' + o.id }, { text: '❌ Отказать', callback_data: 'no:' + o.id }] : null;
  return row ? { inline_keyboard: [row] } : undefined;
}

export function alertText(o, cat, auto, withReceipt) {
  return `🆕 Новый заказ ${o.id}\n🎮 ${gameTitle(o.region)}\n${o.pkg_label} · ${o.price_kgs} сом${profitText(o.price_kgs, cat)} · ${o.method}\nID ${o.player_id}${o.server_id === '-' ? '' : ' (' + o.server_id + ')'}${auto ? '' : '\n⚠️ Выдача вручную (нет авто-оффера)' + marketHint(o).text}${withReceipt ? '\n📎 Чек приложен' : ''}\nПроверьте оплату и нажмите кнопку ниже.`;
}

// GET /api/recent — публично: последние выданные заказы без персональных данных (игра, пакет, время) + счётчики
const recentCache = new Map(); // минута в памяти: запрос читает тысячи строк, частыми обращениями можно было выбрать дневной лимит базы
export async function listRecentDeliveries(env, game = '') {
  game = String(game || '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20);
  if (game && game !== 'mlbb' && !GAMES[game]) return { items: [], total: 0, median_sec: 0 };
  const hot = recentCache.get(game);
  if (hot && Date.now() - hot.at < 60000) return hot.v;
  const cond = !game ? '' : game === 'mlbb' ? " AND region IN ('global','russia','indonesia','turkey','malaysia','philippines','singapore','brazil','usa')" : ' AND region = ?';
  const bind = game && game !== 'mlbb' ? [game] : [];
  const rows = (await env.DB.prepare("SELECT region, pkg_label, player_id, confirmed_at, finished_at FROM orders WHERE status = 'delivered' AND finished_at > 0" + cond + " ORDER BY finished_at DESC LIMIT 30").bind(...bind).all()).results || [];
  const total = (await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'delivered' AND finished_at > 0" + cond).bind(...bind).first()) || { n: 0 };
  const now = Date.now();
  const took = r => (r.confirmed_at > 0 ? Math.round((r.finished_at - r.confirmed_at) / 1000) : 0);
  const secs = rows.map(took).filter(x => x >= 1 && x <= 600).sort((a, b) => a - b);
  const items = rows.slice(0, 8).map(r => {
    const t = took(r);
    const pid = String(r.player_id || '').replace(/\D/g, ''); // получатель: только 2 первые и 2 последние цифры
    const who = pid.length >= 6 ? pid.slice(0, 2) + '•••' + pid.slice(-2) : '';
    return { who, game: MLBB_REGIONS.includes(r.region) ? 'mlbb' : r.region, title: gameTitle(r.region), pkg: String(r.pkg_label || '').replace(/\s*\(.*\)\s*$/, ''), ago: Math.max(0, Math.round((now - r.finished_at) / 1000)), took: t >= 1 && t <= 600 ? t : 0 };
  });
  const v = { items, total: total.n, median_sec: secs.length ? secs[Math.floor(secs.length / 2)] : 0 };
  recentCache.set(game, { at: Date.now(), v });
  return v;
}

// POST /api/orders — публично (с сайта)
export async function createOrder(env, ip, b, userId = null, opts = {}) {
  const region = clean(b.region, 20) || 'global';
  const game = GAMES[region]; // undefined = Mobile Legends
  if (game && game.disabled) return { error: 'Пока что недоступно' }; // игра временно отключена
  const kind = game && game.kind; // 'username' (Telegram) | 'none' (Roblox) | undefined
  let player, server;
  if (kind === 'none') { player = '-'; server = '-'; }
  else if (kind === 'username') {
    const u = clean(b.playerId, 40).replace(/^@/, '');
    if (!/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(u)) return { error: 'Проверьте Telegram @username (5–32 символа: латиница, цифры, _)' };
    player = '@' + u; server = '-';
  } else {
    player = digits(b.playerId, 25); // у Honor of Kings ID из 20 цифр
    if (!game) server = digits(b.serverId, 8);
    else if (game.serverText) server = digits(b.serverId, 8);
    else if (game.servers) server = game.servers.includes(String(b.serverId)) ? String(b.serverId) : '';
    else server = '-';
    if (!game && region === 'global' && /^6\d{3}$/.test(server)) return { error: 'Сервер 6xxx — российский. Выберите регион «Россия»' };
    if (!game && (player.length < 6 || player.length > 10 || server.length < 3 || server.length > 5)) return { error: 'Проверьте ID (6–10 цифр) и Zone ID (4–5 цифр) — вводите их в отдельные поля' };
    if (player.length < 5 || !server || (game && game.serverText && server.length < 3)) return { error: game ? 'Проверьте ID и сервер' : 'Проверьте ID и Zone ID' };
  }
  if (!opts.promo) {
    const debt = await debtBlock(env, { userId, tgChat: opts.tgChat || 0, player });
    if (debt) return { error: `${userId && debt.owner === 'g:' + userId ? debt.reason : 'По этому клиенту есть долг'}. Пополните баланс на ${Math.abs(debt.balance)} сом, и покупки снова станут доступны.`, status: 403 };
  }
  const pkg = clean(b.pkg, 60);
  const price = Math.max(0, Math.min(10000000, Math.floor(Number(b.price) || 0)));
  if (!pkg || (!price && !opts.promo)) return { error: 'Не указан пакет или сумма' };
  // защита от мусорных заказов: телефон обязателен (до ИП), цена не ниже реальной стоимости пакета
  // номер телефона необязателен; если указан — проверяем по чёрному списку (последние 9 цифр)
  if (!opts.promo && String(b.phone || '').replace(/\D/g, '').length >= 9) {
    try {
      await env.DB.prepare('CREATE TABLE IF NOT EXISTS blacklist (kind TEXT NOT NULL, value TEXT NOT NULL, reason TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL, PRIMARY KEY (kind, value))').run();
      const bl = await env.DB.prepare("SELECT 1 AS x FROM blacklist WHERE kind = 'phone' AND value = ?").bind(String(b.phone || '').replace(/\D/g, '').slice(-9)).first();
      if (bl) return { error: 'Заказ невозможен. Напишите в поддержку.', status: 403 };
    } catch (e) { /* без проверки не блокируем */ }
  }
  if (!opts.promo && await isGameOff(env, region)) return { error: GAME_OFF_TEXT, status: 503 };
  if (!opts.promo && (OFF_PKGS.includes(region + ':' + pkg) || await isPkgOff(env, region + ':' + pkg))) return { error: 'Этот пакет временно недоступен. Выберите другой или попробуйте позже.' };
  const cat0 = catEntry(region, pkg);
  const refPack = ((SHOP.find(x => x.id === region) || { packs: [] }).packs.find(x => x.k === pkg)) || null;
  if (!opts.promo && !refPack && !(region === 'tgstars' && cat0)) return { error: 'Такого пакета нет. Обновите страницу и выберите пакет заново.' };
  if (!opts.promo && await isBanned(env, opts.owner || (userId ? 'g:' + userId : ''), player)) return { error: 'Заказ невозможен. Напишите в поддержку.', status: 403 };
  if (!opts.promo && region === 'tgstars' && !cat0) return { error: 'Количество звёзд: от 50 до 10 000' };
  if (!opts.promo && region === 'tgstars' && /^[1-9]\d{1,4}$/.test(pkg) && price < starsPrice(Number(pkg))) return { error: 'Цена изменилась, обновите страницу' };
  // нижняя граница суммы: по себестоимости; если её нет (ручной пак), по цене конкурента, иначе 20 сом
  // количество одинаковых пакетов в одном заказе (как «14 алмазов × 4»): цена и себестоимость × qty, выдача цепочкой заказов FazerCards (offer|offer|…)
  let qty = 1;
  if (!opts.promo) {
    qty = Math.floor(Number(b.qty) || 1);
    if (qty < 1 || qty > 10) return { error: 'Количество: от 1 до 10' };
    if (qty > 1 && ((refPack && refPack.first) || region === 'russia' || region === 'tgstars' || !cat0 || !cat0.offer || (game && (game.direct || game.type === 'gift_cards')) || /pass/i.test(pkg))) return { error: 'Для этого пакета количество изменить нельзя' };
  }
  const minPrice = cat0 && cat0.cost > 0 ? Math.floor(cat0.cost * USD_KGS) * qty : (COMPETITOR_PRICES[region + ':' + pkg] ? COMPETITOR_PRICES[region + ':' + pkg].price : 20) * qty;
  if (!opts.promo && price < minPrice) return { error: 'Цена изменилась, обновите страницу' };
  // цена с сайта не ниже каталожной (shop_data.js, генерируется из index.html). До 28.12.2026 был запас 6% на скидку выходных: ею можно было самому себе сбить цену
  if (!opts.promo) {
    const auto = await getAuto(env), up = auto[region + '|' + pkg], s50 = auto['tgstars|50'];   // поднятая цена (avail.js), если закупка выросла
    const ref = refPack ? Math.max(refPack.p, up ? up[0] : 0) : region === 'tgstars' && s50 ? Math.ceil(Number(pkg) * s50[0] / 50 / 5) * 5 : 0;
    if (ref > 0 && price < ref * qty) return { error: 'Цена изменилась, обновите страницу' };
  }

  // «500+500» второй раз на тот же ID поставщик не выдаёт (висит и отменяется): отказываем до оплаты. «50+5» повторно проходит, его не трогаем
  if (!opts.promo && pkg === '500+500' && refPack && refPack.first) {
    const was = await env.DB.prepare("SELECT 1 AS x FROM orders WHERE player_id = ? AND server_id = ? AND region = ? AND pkg = ? AND status IN ('delivered','processing') LIMIT 1").bind(player, server, region, pkg).first();
    if (was) return { error: 'На этот ID уже покупали пакет 500+500, а бонус даётся один раз. Выберите обычный пакет. Деньги не списаны.', status: 409 };
  }

  // защита от спама: не более 8 заказов с одного IP за час
  if (ip) {
    const r = await env.DB.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(user_id = ?),0) AS u FROM orders WHERE (ip = ? OR user_id = ?) AND created_at > ?').bind(userId, ip, userId, Date.now() - 3600000).first();
    if (r && (r.u >= 8 || r.c >= 60)) return { error: 'Слишком много заказов, попробуйте позже', status: 429 };
  }
  // защита от дублей: повторное «Оплатить» с тем же аккаунтом, пакетом и суммой за 30 минут возвращает прежний неоплаченный заказ
  if (!opts.promo && clean(b.method, 30) !== 'Баланс') {
    try {
      const method = clean(b.method, 30);
      const who = userId ? ['user_id = ?', String(userId)] : ip ? ['ip = ?', ip] : null;
      const dup = who && await env.DB.prepare(
        `SELECT id, secret, status FROM orders WHERE status IN ('new','manual') AND region = ? AND player_id = ? AND server_id = ? AND pkg = ? AND price_kgs = ? AND method = ? AND created_at > ? AND ${who[0]} AND NOT EXISTS (SELECT 1 FROM finik_payments p WHERE p.order_id = orders.id) ORDER BY created_at DESC LIMIT 1`
      ).bind(region, player, server, pkg, price, method, Date.now() - 1800000, who[1]).first();
      if (dup && dup.secret) return { id: dup.id, status: dup.status, secret: dup.secret };
    } catch (e) { /* без проверки создаём как обычно */ }
  }
  const cat = cat0;
  // название пакета берём из каталога, а не из запроса: иначе в уведомление владельцу и на страницу заказа можно подсунуть любой текст
  const label = (opts.promo ? clean(b.pkgLabel || pkg, 100) : refPack ? refPack.l : region === 'tgstars' ? pkg + ' звёзд' : pkg.replace(/_/g, ' ')) + (qty > 1 ? ' × ' + qty : '');
  const now = Date.now();
  let id = '';
  const secret = newSecret();
  const auto = !!(cat && cat.cost > 0 && (cat.cost * qty <= MAX_AUTO_COST_USD || opts.forceAuto));
  // номер заказа: DK-1001, DK-1002… (по порядку; старые заказы с длинными кодами DKXXXXXXXX остаются как есть)
  await ensureOrderLang(env);
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt < 4) {
      const r = await env.DB.prepare("SELECT MAX(CAST(SUBSTR(id, 4) AS INTEGER)) AS n FROM orders WHERE id LIKE 'DK-%'").first();
      id = 'DK-' + (Math.max(1000, Number(r && r.n) || 0) + 1 + attempt);
    } else id = newCode();
    try {
      await env.DB.prepare(
        `INSERT INTO orders (id,created_at,updated_at,player_id,server_id,region,pkg,pkg_label,price_kgs,method,phone,offer_id,cost_usd,status,ip)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      ).bind(id, now, now, player, server, region, pkg, label, price, clean(b.method, 30), clean(b.phone, 30),
        auto ? Array(qty).fill(cat.offer).join('|') : '', auto ? cat.cost * qty : 0, auto ? 'new' : 'manual', ip || '').run();
      break;
    } catch (e) { if (attempt === 5) throw e; }
  }
  // язык сайта при заказе (письма и уведомления по заказу); сбой не должен ломать заказ
  if (b.lang === 'en') { try { await env.DB.prepare("UPDATE orders SET lang = 'en' WHERE id = ?").bind(id).run(); } catch (e) {} }
  // привязка к аккаунту (если клиент вошёл через Google); сбой не должен ломать заказ
  if (userId) { try { await env.DB.prepare('UPDATE orders SET user_id = ? WHERE id = ?').bind(userId, id).run(); } catch (e) {} }
  // секрет заказа: по нему клиент без входа может увидеть выданный код (колонка secret; сбой не должен ломать заказ)
  try { await env.DB.prepare('UPDATE orders SET secret = ? WHERE id = ?').bind(secret, id).run(); } catch (e) {}
  // Заказ «с чеком на сайте» (deferNotify): уведомляем позже, когда придёт чек, одним сообщением с фото.
  if (!b.deferNotify) await notify(env, alertText({ id, region, pkg, pkg_label: label, price_kgs: price, method: clean(b.method, 30), player_id: player, server_id: server }, cat, auto));
  // письмо «заказ принят» отправляем только после подтверждения оплаты (confirmOrder), не при создании
  return { id, status: auto ? 'new' : 'manual', secret };
}

export async function getOrderPublic(env, id, secret, sub = null) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(clean(id, 20)).first();
  if (!o) return null;
  // чужому (без секрета и не из своего аккаунта) — только статус: номера идут подряд, по ним читалась вся история продаж
  if (!(o.secret && safeEq(secret, o.secret)) && !(sub && o.user_id && String(o.user_id) === String(sub))) return { id: o.id, status: o.status };
  const v = publicView(o);
  // выданный код видит только тот, у кого секрет заказа (его получает браузер, оформивший заказ)
  if (o.status === 'delivered' && o.delivery && safeEq(secret, o.secret)) v.delivery = o.delivery;
  // страница заказа: ID, способ оплаты и ссылка на оплату — тоже только по секрету (номера заказов идут подряд, без секрета их видеть нельзя)
  if (o.secret && safeEq(secret, o.secret)) {
    v.mine = true; v.player_id = o.player_id; v.server_id = o.server_id; v.method = o.method;
    if (o.status === 'new' && !/^\[hold\]/.test(o.fail_reason || '') && o.pay_url && Number(o.pay_exp) > Date.now()) { v.pay_url = o.pay_url; v.pay_exp = Number(o.pay_exp); }
  }
  return v;
}

let ordersIdx = false;
async function ensureOrdersIdx(env) {
  if (ordersIdx) return;
  try { await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at)').run(); ordersIdx = true; } catch (e) { /* не критично */ }
}
// сколько заказов требует действия (для значка в админке): считаем по индексу статуса, без выгрузки списка
export async function countActionable(env) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE status IN ('new','refund_due','manual') AND NOT (status = 'new' AND method = 'Finik')").first();
  return { n: r ? r.n : 0 };
}
export async function listOrders(env, status) {
  await ensureOrdersIdx(env);
  const q = status && status !== 'all'
    ? env.DB.prepare('SELECT * FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT 200').bind(status)
    : env.DB.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 200');
  const { results } = await q.all();
  // старые заказы, требующие действия (возврат и т.п.), не должны выпадать из списка за пределы 200 последних: иначе значок есть, а в списке пусто
  if (!status || status === 'all' || status === 'refund_due' || status === 'manual' || status === 'new') {
    const ids = new Set(results.map(o => o.id));
    const { results: old } = await env.DB.prepare("SELECT * FROM orders WHERE status IN ('new','refund_due','manual') AND NOT (status = 'new' AND method = 'Finik') ORDER BY created_at DESC LIMIT 50").all();
    for (const o of old) if (!ids.has(o.id) && (!status || status === 'all' || o.status === status)) results.push(o);
  }
  return results.map(({ ip, ...o }) => o);
}

async function setStatus(env, id, patch) {
  const keys = Object.keys(patch);
  const sets = keys.map(k => k + ' = ?').join(', ');
  await env.DB.prepare(`UPDATE orders SET ${sets}, updated_at = ? WHERE id = ?`).bind(...keys.map(k => patch[k]), Date.now(), id).run();
}

// Заказ оплачен: платёж Finik на полную сумму, списание с баланса на полную сумму, либо внутренний промо-заказ с ценой 0
export async function orderPaid(env, o) {
  const price = Number(o.price_kgs) || 0;
  if (!(price > 0)) return false;
  const fp = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM finik_payments WHERE order_id = ?').bind(o.id).first().catch(() => null);
  if (fp && Number(fp.s) + 0.01 >= price) return true;
  const wp = await env.DB.prepare("SELECT COALESCE(SUM(-amount),0) AS s FROM wallet_tx WHERE kind = 'spend' AND ref = ?").bind(o.id).first().catch(() => null);
  return !!(wp && Number(wp.s) >= Math.round(price));
}

// Второй рубеж после взлома 28.12.2026: даже если кто-то снова подделает баланс, деньги поставщику сами не уйдут.
// 1) баланс начислен вручную, а не заработан платежами/возвратами/бонусами; 2) закупки за час или сутки выше обычных (рекорд: $406 в час, $676 в сутки).
const SPEND_HOUR_USD = 450, SPEND_DAY_USD = 800;
const SPENT = "status != 'new' AND COALESCE(fz_status,'') != 'refund'";
// Проигрываем историю кошелька: сначала тратятся настоящие деньги, потом начисленные вручную. Старые одобренные покупки новым не мешают
async function unbacked(env, owner, id) {
  const { results } = await env.DB.prepare('SELECT amount, kind, ref FROM wallet_tx WHERE owner = ? ORDER BY id').bind(owner).all();
  const key = r => String(r.ref).replace(/-diff$/, ''), spent = new Set(results.filter(r => r.kind === 'spend').map(r => r.ref)), back = {};
  for (const r of results) if (r.kind === 'refund' && spent.has(key(r))) back[key(r)] = (back[key(r)] || 0) + r.amount;
  let real = 0;
  for (const r of results) {
    if (r.kind === 'refund' && spent.has(key(r))) continue;
    if ((r.kind === 'admin' || r.kind === 'manual') && r.amount > 0) continue;
    real += r.amount + (r.kind === 'spend' ? back[r.ref] || 0 : 0);
    if (r.kind === 'spend' && r.ref === id) return real < 0;
    if (r.kind === 'spend' || r.kind === 'admin' || r.kind === 'manual') real = Math.max(0, real);
  }
  return true;
}
async function holdReason(env, o) {
  if (o.method === 'Баланс') {
    const t = await env.DB.prepare("SELECT owner FROM wallet_tx WHERE kind = 'spend' AND ref = ?").bind(o.id).first();
    if (!t || await unbacked(env, t.owner, o.id)) return 'оплачен балансом, который начислен вручную, а не пополнен через Finik';
  }
  const now = Date.now(), c = Number(o.cost_usd) || 0;
  const r = await env.DB.prepare('SELECT COALESCE(SUM(cost_usd),0) AS d, COALESCE(SUM(CASE WHEN confirmed_at > ? THEN cost_usd ELSE 0 END),0) AS h FROM orders WHERE confirmed_at > ? AND ' + SPENT).bind(now - 3600000, now - 86400000).first();
  if (r.h + c > SPEND_HOUR_USD) return `закупки за час выше $${SPEND_HOUR_USD}`;
  if (r.d + c > SPEND_DAY_USD) return `закупки за сутки выше $${SPEND_DAY_USD}`;
  return '';
}
async function holdOrder(env, o, why) {
  // условие в WHERE: владельцу пишем один раз и не трогаем заказ, который уже ушёл в работу
  const upd = await env.DB.prepare("UPDATE orders SET fail_reason = ?, updated_at = ? WHERE id = ? AND status = 'new' AND COALESCE(fail_reason,'') NOT LIKE '[hold]%'").bind('[hold] ' + why, Date.now(), o.id).run();
  if (upd.meta.changes) await notify(env, `🛑 Заказ ${o.id} придержан: ${why}.\n${orderCard(o)}\n\nДеньги поставщику НЕ отправлены. Проверьте заказ и решите:`, adminButtons(o));
  return { error: why, status: 409, hold: true };
}
// Чёрный список: аккаунт клиента (owner) или получатель (player: ID игрока либо @username)
async function isBanned(env, owner, player) {
  try { return !!(await env.DB.prepare("SELECT 1 AS x FROM blacklist WHERE (kind = 'owner' AND value = ?) OR (kind = 'player' AND value = ?)").bind(owner, String(player).toLowerCase()).first()); } catch (e) { return false; }
}

// Подтверждение оплаты: отправляем заказ на FazerCards (один раз, ключ идемпотентности = код заказа)
// byOwner: владелец нажал «Подтвердить и выдать» в боте — тогда лимиты ниже не действуют (проверка оплаты действует всегда)
// Отмена оплаченного заказа из-за подорожавшей закупки: метка [price] в fail_reason меняет тексты клиенту (бот, сайт)
async function cancelByPrice(env, o, cost, quiet) {   // quiet: клиент увидит ответ сразу (оплата с баланса), второе сообщение не нужно
  const note = ` [price] закупка подорожала до $${cost}`;
  if (await ownerForOrder(env, o)) {
    if (!(await claim(env, o, 'balance', note))) return { error: 'Заказ уже обработан', status: 409, hold: true };
    await refundOrderToWallet(env, { ...o, fail_reason: note });
    if (!quiet) await tgNotifyOrder(env, o.id, 'balance');
  } else {
    if (!(await claim(env, o, 'refund_due', note))) return { error: 'Заказ уже обработан', status: 409, hold: true };
    await notify(env, `💲 Заказ ${o.id} отменён: закупка подорожала до $${cost}, вышел бы убыток. У клиента нет аккаунта, верните ${o.price_kgs} сом (${o.method}, тел. ${o.phone || '—'}) и нажмите «Деньги отправлены».`);
    await tgNotifyOrder(env, o.id, 'refund');
  }
  return { error: 'Закупка подорожала, заказ отменён, деньги вернулись клиенту', status: 409, hold: true, priceChanged: true };
}

export async function confirmOrder(env, id, byOwner = false, quiet = false) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (o.status !== 'new') return { error: 'Заказ уже обработан (статус: ' + o.status + ')', status: 409 };
  if (!o.offer_id) return { error: 'Для этого пакета нет авто-выдачи, выдайте вручную', status: 409 };
  // защита от выдачи без оплаты: нужен платёж Finik на полную сумму, списание с баланса или промо (иначе даже админ-токен не потратит деньги у поставщика)
  if (!(await orderPaid(env, o))) { await notify(env, `🛡 Заказ ${id}: выдача отклонена, оплата не найдена или неполная (Finik или баланс).`); return { error: 'Оплата не найдена: выдача заблокирована', status: 402 }; }
  if (!FZ_READY) return { error: 'Авто-выдача ещё не включена. Выдайте заказ вручную и нажмите «Выдал вручную».', status: 503 };
  if (!byOwner && /^\[hold\]/.test(o.fail_reason || '')) return { error: 'ждёт решения владельца', status: 409, hold: true };
  const hold = byOwner ? '' : await holdReason(env, o);
  if (hold) return holdOrder(env, o, hold);
  // закупка успела подорожать, и заказ ушёл бы в убыток: не покупаем, деньги клиенту на баланс
  if (o.method !== 'promo' && o.method !== 'Для себя') {
    const cost = await lossNow(env, o);
    if (cost) return cancelByPrice(env, o, cost, quiet);
  }
  // сразу блокируем повторное нажатие
  // лимиты закупок повторены в WHERE: пачка одновременных заказов не проскочит между проверкой и блокировкой
  const now = Date.now(), lim = byOwner ? 1e9 : 0;
  const lock = await env.DB.prepare("UPDATE orders SET status='processing', confirmed_at=?1, updated_at=?1 WHERE id=?2 AND status='new' AND (SELECT COALESCE(SUM(cost_usd),0) FROM orders WHERE confirmed_at > ?3 AND " + SPENT + ") + cost_usd <= ?4 AND (SELECT COALESCE(SUM(cost_usd),0) FROM orders WHERE confirmed_at > ?5 AND " + SPENT + ") + cost_usd <= ?6")
    .bind(now, id, now - 3600000, lim || SPEND_HOUR_USD, now - 86400000, lim || SPEND_DAY_USD).run();
  if (!lock.meta.changes) {
    const again = byOwner ? '' : await holdReason(env, o);
    return again ? holdOrder(env, o, again) : { error: 'Заказ уже обработан', status: 409 };
  }
  try {
    const fz = await fzCreateOrder(env, {
      region: o.region, offerId: o.offer_id, playerId: o.player_id, serverId: o.server_id, idempotencyKey: o.id,
    });
    await setStatus(env, id, { fz_order_id: fz.id || '', fz_status: fz.status || '' });
    await sendOrderMail(env, id, 'created', gameTitle);
    if (o.method !== 'promo' && o.method !== 'Для себя') await tgNotifyOrder(env, id, 'paid', gameTitle); // «Оплата получена» клиенту в Telegram (если он в боте или привязал Telegram)
    await syncFromFz(env, { ...o, fz_order_id: fz.id }, fz);
    return { ok: true, fz_status: fz.status };
  } catch (e) {
    // чёткий отказ FazerCards (4xx: нет денег на балансе, подписка, неверный пакет): заказ не создан, можно повторить
    if (e && e.status >= 400 && e.status < 500) {
      await setStatus(env, id, { status: 'new', fail_reason: String(e.message || e).slice(0, 250) });
      if (/No matching offer/i.test(String(e.message || ''))) await markPkgOff(env, o.region + ':' + o.pkg, 'ошибка заказа');
      await notify(env, `⚠️ Заказ ${id}: FazerCards отказал (${String(e.message || e).slice(0, 150)}). Заказ остался в «Ждёт оплаты».`);
      return { error: 'FazerCards отказал: ' + (e.message || e), status: 502 };
    }
    // неизвестно, дошёл ли запрос (сеть/5xx): оставляем processing, cron повторит с тем же ключом (двойного списания не будет)
    await setStatus(env, id, { fail_reason: 'Ошибка связи с FazerCards: ' + String(e.message || e).slice(0, 200) });
    await notify(env, `⚠️ Заказ ${id}: не удалось связаться с FazerCards (${String(e.message || e).slice(0, 120)}). Проверьте его в кабинете FazerCards.`);
    return { error: 'Не удалось связаться с FazerCards: ' + (e.message || e), status: 502 };
  }
}

// ---------- Россия → Global: если аккаунт оказался Global, повторяем заказ там с равным пакетом, разницу возвращаем на баланс ----------
const ALT_KEEP_MIN = { 'Diamond Pass (weekly)': 215, '165+0': 276 }; // недельный пропуск: Global стоит 180, оставляем 215 (прибыль ~87)
const ALT_MIN_PROFIT_KGS = 10; // повтор в Global только если после комиссии 2% остаётся хотя бы столько прибыли (цена для клиента не растёт)
function globalEquivalent(o) {
  const ru = (SHOP.find(x => x.id === 'russia') || { packs: [] }).packs.find(p => p.k === o.pkg);
  const gl = (SHOP.find(x => x.id === 'global') || { packs: [] }).packs.filter(p => !p.first && (CATALOGS.global || {})[p.k]);
  let alt = null;
  if (o.pkg === '6000+0') alt = { k: '5532+706', l: '6238 алмазов (4649+883, затем 625+81)', p: 8850, t: 6238, seq: true }; // два заказа по очереди
  else if (/pass/i.test(o.pkg)) alt = gl.find(p => p.k === 'Weekly Diamond Pass');
  else if (ru) alt = gl.filter(p => p.t >= ru.t && p.t <= ru.t * 1.5).sort((a, b) => a.p - b.p || a.t - b.t)[0];
  if (!alt) return null;
  const price = Number(o.price_kgs);
  const cat = CATALOGS.global[alt.k];
  const floor = ALT_KEEP_MIN[o.pkg] || 0; // для некоторых пакетов оставляем клиенту цену выше Global (больше прибыли)
  const keep = Math.min(Math.max(alt.p, floor), price); // клиент платит не больше, чем заплатил в России
  if (keep - cat.cost * USD_KGS - keep * 0.02 < ALT_MIN_PROFIT_KGS) return null; // не уходим в убыток
  return { key: alt.k, label: alt.l, price: keep, offer: cat.offer, cost: cat.cost, seq: !!alt.seq };
}
async function retryInGlobal(env, o) {
  const alt = globalEquivalent(o);
  if (!alt) return false;
  const diff = Math.round(Number(o.price_kgs) - alt.price);
  const lock = await env.DB.prepare("UPDATE orders SET region='global', pkg=?, pkg_label=?, offer_id=?, cost_usd=?, price_kgs=?, fz_order_id='', fz_status='', fail_reason=?, updated_at=? WHERE id=? AND region='russia' AND status='processing'")
    .bind(alt.key, alt.label, alt.offer, alt.cost, alt.price, '[alt] Россия → Global (аккаунт не России)' + (alt.seq ? ' [seq]' : ''), Date.now(), o.id).run();
  if (!lock.meta.changes) return true; // уже перенёс другой обработчик
  const o2 = { ...o, region: 'global', pkg: alt.key, pkg_label: alt.label, offer_id: alt.offer, cost_usd: alt.cost, price_kgs: alt.price };
  const profit = Math.round(alt.price - alt.cost * USD_KGS - alt.price * 0.02);
  let note = `🔁 Заказ ${o.id}: не подошёл регион «Россия», заказываем в Global: ${alt.label}. Клиент платит ${alt.price} сом, прибыль +${profit} сом.`;
  try {
    // seq: заказываем только первую часть, вторую создаст pollProcessing, когда первая выполнится
    const f2 = await fzCreateOrder(env, { region: 'global', offerId: alt.seq ? alt.offer.split('|')[0] : alt.offer, playerId: o.player_id, serverId: o.server_id, idempotencyKey: o.id + '-g' });
    await setStatus(env, o.id, { fz_order_id: f2.id || '', fz_status: f2.status || '' });
    await syncFromFz(env, { ...o2, fz_order_id: f2.id, fail_reason: '[alt]' + (alt.seq ? ' [seq]' : '') }, f2);
  } catch (e) { note += ' (ответ FazerCards пока не получен, повторим автоматически)'; }
  // разница между ценой России и Global: на баланс клиента, гостю — вручную
  if (diff >= 5) {
    const owner = await ownerForOrder(env, o);
    let done = false;
    if (owner) {
      const r = await credit(env, owner, diff, 'refund', o.id + '-diff', `Разница Россия→Global · заказ ${o.id}`);
      if (r.ok) {
        done = true;
        note += ` Разница ${diff} сом зачислена на баланс клиента (${await ownerLabel(env, owner)}).`;
        await tellOwner(env, owner, `🔁 <b>Заказ ${esc(o.id)}</b>: ваш аккаунт оказался Global, пополнили ${esc(alt.label)}. Разница ${diff} сом зачислена на ваш баланс.`);
      }
    }
    if (!done) note += ` ⚠️ Клиенту нужно вернуть разницу ${diff} сом (${o.method}, тел. ${o.phone || '—'}): аккаунта для баланса нет.`;
  }
  await notify(env, note);
  return true;
}

// Составной пакет «по очереди»: [seq] в fail_reason, offer_id вида a|b, fz_order_id содержит уже созданные части
function seqPending(o) {
  if (!/\[seq\]/.test(o.fail_reason || '')) return false;
  const need = String(o.offer_id || '').split('|').length, have = String(o.fz_order_id || '').split(',').filter(Boolean).length;
  return have < need;
}

// Приводим наш статус к статусу FazerCards
export async function syncFromFz(env, o, fz) {
  const st = fz.status;
  // Заказ у нас уже закрыт (деньги вернули или товар выдан): поздний ответ поставщика не должен вернуть деньги второй раз
  const cur = await env.DB.prepare('SELECT status, fz_status FROM orders WHERE id = ?').bind(o.id).first();
  if (cur && (['balance', 'refund_due', 'refunded', 'cancelled'].includes(cur.status) || (cur.status === 'delivered' && st === 'refund'))) {
    if (cur.fz_status === st) return; // об этом уже сообщали
    if (st === 'completed' && cur.status === 'balance') {
      const upd = await env.DB.prepare("UPDATE orders SET status = 'delivered', fz_status = ?, delivery = COALESCE(?, delivery), finished_at = ?, updated_at = ? WHERE id = ? AND status = 'balance'").bind(st, (fz.codes || []).join('\n') || null, Date.now(), Date.now(), o.id).run();
      if (upd.meta.changes) await chargeDoubleDelivery(env, o, true);
      return;
    }
    await setStatus(env, o.id, { fz_status: st });
    if (st === 'completed') await notify(env, `⚠️ Заказ ${o.id} поставщик всё-таки выполнил, а у нас он уже закрыт («${cur.status}»).${cur.status === 'refund_due' ? ' Деньги клиенту НЕ переводите: товар он получил.' : ' Проверьте, не получил ли клиент и товар, и деньги.'}\n${orderCard(o)}`);
    else if (cur.status === 'delivered') await notify(env, `ℹ️ Заказ ${o.id} уже выдан, а поставщик вернул вам за него деньги. Клиенту автоматически ничего не возвращаю, проверьте заказ.\n${orderCard(o)}`);
    return;
  }
  if (seqPending(o) && st !== 'refund' && st !== 'failed') return; // ждём вторую часть, пока не «выдан»
  if ((st === 'completed' || st === 'refund' || st === 'failed') && o.status !== 'delivered' && await isManualDone(env, o.id)) {
    // заказ уже выдан вручную владельцем: клиенту ничего не возвращаем, а если поставщик всё же выполнил заказ, ставим долг
    const upd = await env.DB.prepare("UPDATE orders SET status = 'delivered', fz_status = ?, finished_at = ?, fail_reason = '', updated_at = ? WHERE id = ? AND status != 'delivered'").bind(st, Date.now(), Date.now(), o.id).run();
    if (!upd.meta.changes) return;
    if (st === 'completed') await chargeDoubleDelivery(env, o);
    else await notify(env, `ℹ️ ${o.id}: поставщик отменил заказ (${String(fz.fail_reason || st).slice(0, 80)}), деньги вернулись вам. Заказ выдан вручную, клиенту ничего не возвращаем, долга нет.`);
    return;
  }
  if (st === 'completed') {
    const isCode = !!(GAMES[o.region] && GAMES[o.region].type === 'gift_cards' && !GAMES[o.region].direct);
    const codes = isCode ? (fz.codes || []) : [];
    if (isCode && !codes.length) {
      // заказ на коды выполнен, но кода в ответе нет: не говорим клиенту «выдан», владелец заберёт код в FazerCards
      await setStatus(env, o.id, { status: 'manual', fz_status: st, fz_order_id: fz.id || o.fz_order_id, finished_at: Date.now(), fail_reason: 'Код не найден в ответе FazerCards — возьмите его в заказе ' + (fz.id || o.fz_order_id) });
      await notify(env, `⚠️ Заказ ${o.id} (${o.pkg_label}): FazerCards выдал заказ ${fz.id || o.fz_order_id}, но код не удалось прочитать автоматически. Откройте заказ в FazerCards, скопируйте код и отправьте клиенту (${o.player_id}), затем нажмите «Выдал вручную».`);
      return;
    }
    // атомарно: уведомления уходят только при первом переходе в «выдан» (вебхук FazerCards и опрос приходят повторно)
    // себестоимость = сколько FazerCards реально списал (если цена правдоподобна: 0.5–2× от каталожной), чтобы прибыль в финансах была точной
    const realCost = Number(fz.price) || 0, oldCost = Number(o.cost_usd) || 0;
    const costFix = realCost > 0 && (!oldCost || (realCost / oldCost > 0.5 && realCost / oldCost < 2)) ? { cost_usd: Math.round(realCost * 10000) / 10000 } : {};
    if (costFix.cost_usd) o = { ...o, cost_usd: costFix.cost_usd };
    const patch = { status: 'delivered', fz_status: st, fz_order_id: fz.id || o.fz_order_id, finished_at: Date.now(), fail_reason: '', ...costFix, ...(isCode ? { delivery: codes.join('\n') } : {}) };
    const keys = Object.keys(patch);
    const upd = await env.DB.prepare(`UPDATE orders SET ${keys.map(k => k + ' = ?').join(', ')}, updated_at = ? WHERE id = ? AND status NOT IN ('delivered','balance','refund_due','refunded','cancelled')`).bind(...keys.map(k => patch[k]), Date.now(), o.id).run();
    if (!upd.meta.changes) return;
    await sendOrderMail(env, o.id, 'delivered', gameTitle);
    await tgNotifyOrder(env, o.id, 'delivered');
    await notify(env, `✅ Заказ ${o.id} выдан\n${orderCard(o)}${isCode ? '\n🔑 Код показан клиенту на сайте.' : ''}`);
  } else if (st === 'partial') {
    // составной пакет: часть выдана, часть возвращена — разбирать вручную
    await setStatus(env, o.id, { status: 'manual', fz_status: st, fz_order_id: fz.id || o.fz_order_id, fail_reason: 'Частично выдан: ' + String(fz.fail_reason || '').slice(0, 200), finished_at: Date.now() });
    await notify(env, `⚠️ Заказ ${o.id}: составной пакет выдан частично (FazerCards ${fz.id}). Проверьте вручную, что получил клиент.`);
  } else if (st === 'refund' || st === 'failed') {
    // поставщик вернул деньги из-за «нет в наличии / временно недоступно»: прячем пак на сайте, чтобы клиенты не повторяли заказ (вернуть: админка → «Наличие паков»)
    const oos = st === 'refund' && /out of stock|(temporarily|currently) unavailable/i.test(String(fz.fail_reason || ''));
    const hint = marketHint(oos ? { ...o, oos: true } : o);
    // клиентский заказ (не «для себя» и не промо): деньги клиента НЕ возвращаем, держим заказ и просим владельца выдать вручную (докупить у конкурента)
    if (oos && o.method !== 'Для себя' && o.method !== 'promo') {
      const why = PER_PLAYER_PKG(o.pkg) ? 'недоступно для этого ID (возможно, набор уже куплен или не открыт)' : 'нет в наличии у поставщика';
      if (/\[oos\]/.test(o.fail_reason || '') || o.status === 'delivered') return; // повтор вебхука: уже держим заказ или он выдан, деньги не трогаем
      // пак прячем только если докупать невыгодно (или цены конкурентов нет): иначе продолжаем продавать и выдаём вручную
      if (hint.profitable !== true && !PER_PLAYER_PKG(o.pkg)) { try { await markPkgOff(env, o.region + ':' + o.pkg, 'нет в наличии у FazerCards'); } catch (e) { /* не мешаем */ } }
      // есть кошелёк клиента (аккаунт или Telegram): возвращаем на баланс сразу, клиент не ждёт
      if (await refundOrderToWallet(env, o)) {
        await setStatus(env, o.id, { status: 'balance', fz_status: st, fail_reason: '[oos] ' + why + ', возврат на баланс автоматически', finished_at: Date.now() });
        await tgNotifyOrder(env, o.id, 'balance');
        await notify(env, `💰 ${why[0].toUpperCase() + why.slice(1)}: заказ ${o.id} автоматически возвращён клиенту на баланс сайта (${o.price_kgs} сом).\n${orderCard(o)}`);
        return;
      }
      await setStatus(env, o.id, { status: 'manual', fz_status: st, fail_reason: '[oos] ' + why + ', выдача вручную', finished_at: 0 });
      const o2 = { ...o, status: 'manual' };
      await notify(env, `📦 ${why[0].toUpperCase() + why.slice(1)}: заказ ${o.id}\n${orderCard(o)}\nКлиент уже оплатил, деньги не возвращены.${hint.text || '\n(цены конкурентов для этого пакета не заданы)'}\n${hint.sameSupplier ? '⚠️ Докупать негде: верните клиенту на баланс или дождитесь поставщика.' : hint.profitable === false ? '⚠️ Докупать невыгодно: лучше вернуть клиенту на баланс.' : 'Выдайте вручную и нажмите «Выдано вручную».'}`, adminButtons(o2));
      return;
    }
    if (oos && !PER_PLAYER_PKG(o.pkg)) { try { await markPkgOff(env, o.region + ':' + o.pkg, 'нет в наличии у FazerCards'); } catch (e) { /* не мешаем возврату */ } }
    if (st === 'refund' && o.region === 'russia' && o.method !== 'Для себя' && o.method !== 'promo' && /region/i.test(String(fz.fail_reason || '')) && !/\[alt\]/.test(o.fail_reason || '') && await retryInGlobal(env, o)) return;
    // failed: деньги гарантированно вернутся только при refund, поэтому клиенту возвращаем деньги только после refund
    if (st === 'refund' && o.method === 'Для себя') {
      await setStatus(env, o.id, { status: 'cancelled', fz_status: st, fail_reason: String(fz.fail_reason || '').slice(0, 300), finished_at: Date.now() });
      await notify(env, `↩️ Заказ для себя ${o.id} не выполнен (${String(fz.fail_reason || '—').slice(0, 150)}). Деньги вернулись на баланс FazerCards.`);
    } else if (st === 'refund' && o.method === 'promo') {
      await setStatus(env, o.id, { status: 'cancelled', fz_status: st, fail_reason: String(fz.fail_reason || '').slice(0, 300), finished_at: Date.now() });
      const back = await releasePromo(env, o.id);
      await notify(env, `↩️ Промо-заказ ${o.id} не выполнен (FazerCards вернул деньги на баланс).${back ? ' Промокод возвращён, клиент может ввести его снова.' : ' Промокод не найден, проверьте таблицу промокодов.'}\nПричина: ${String(fz.fail_reason || '—').slice(0, 150)}`);
    } else if (st === 'refund' && await refundOrderToWallet(env, o)) {
      // деньги сразу вернулись на баланс клиента (кошелёк по аккаунту сайта или Telegram), клиент может заказать заново
      await setStatus(env, o.id, { status: 'balance', fz_status: st, fail_reason: String(fz.fail_reason || '').slice(0, 300), finished_at: Date.now() });
      await tgNotifyOrder(env, o.id, 'balance');
    } else if (st === 'refund') {
      await setStatus(env, o.id, { status: 'refund_due', fz_status: st, fail_reason: String(fz.fail_reason || '').slice(0, 300), finished_at: Date.now() });
      await notify(env, `↩️ Заказ ${o.id} не выполнен (FazerCards вернул деньги на баланс).\nВерните клиенту ${o.price_kgs} сом (${o.method}, тел. ${o.phone || '—'}) и нажмите «Деньги отправлены» под заказом (команда «Нужно действие»).\nПричина: ${String(fz.fail_reason || '—').slice(0, 150)}`);
      await tgNotifyOrder(env, o.id, 'refund');
    } else {
      await setStatus(env, o.id, { fz_status: st, fail_reason: String(fz.fail_reason || '').slice(0, 300) });
      await notify(env, `⚠️ Заказ ${o.id}: FazerCards вернул failed. Ждём финальный статус (refund/completed), клиенту пока ничего не возвращайте.`);
    }
  } else if (st) {
    await setStatus(env, o.id, { fz_status: st });
  }
}

// Опрос FazerCards по зависшим заказам (cron раз в минуту + кнопка «Обновить»)
export async function pollProcessing(env) {
  const { results } = await env.DB.prepare(
    "SELECT * FROM orders WHERE status='processing' AND confirmed_at > ? ORDER BY confirmed_at LIMIT 25"
  ).bind(Date.now() - 7 * 86400000).all();
  let n = 0;
  for (const o of results) {
    try {
      let fz;
      if (o.fz_order_id && seqPending(o)) {
        // следующая часть заказываем только после выполнения предыдущей
        const ids = String(o.fz_order_id).split(',').filter(Boolean), offers = String(o.offer_id).split('|');
        const last = await fzGetOrder(env, ids[ids.length - 1]);
        if (last.status === 'completed') {
          const nxt = await fzCreateOrder(env, { region: o.region, offerId: offers[ids.length], playerId: o.player_id, serverId: o.server_id, idempotencyKey: o.id + '-g' + (ids.length ? '-' + (ids.length + 1) : '') });
          const all = ids.concat(nxt.id).join(',');
          await setStatus(env, o.id, { fz_order_id: all, fz_status: nxt.status || '' });
          o.fz_order_id = all;
          await syncFromFz(env, o, await fzGetOrder(env, all)); n++;
        } else if (last.status === 'refund' || last.status === 'failed') { await syncFromFz(env, o, last); n++; }
        continue;
      }
      if (o.fz_order_id) fz = await fzGetOrder(env, o.fz_order_id);
      else {
        // запрос на создание мог оборваться: повтор с тем же ключом безопасен (вернёт тот же заказ, без второго списания)
        fz = await fzCreateOrder(env, { region: o.region, offerId: o.offer_id, playerId: o.player_id, serverId: o.server_id, idempotencyKey: o.id + (/\[alt\]/.test(o.fail_reason || '') ? '-g' : '') });
        await setStatus(env, o.id, { fz_order_id: fz.id });
        o.fz_order_id = fz.id;
      }
      await syncFromFz(env, o, fz); n++;
    } catch (e) { /* повторим на следующей минуте */ }
  }
  // деньги клиенту уже вернули, а поставщик ещё не ответил: досматриваем до финала (составные заказы вебхук не находит)
  const late = await env.DB.prepare("SELECT * FROM orders WHERE status IN ('balance','refund_due') AND COALESCE(fz_order_id,'') != '' AND COALESCE(fz_status,'') NOT IN ('completed','refund','partial') AND confirmed_at > ? ORDER BY confirmed_at DESC LIMIT 10").bind(Date.now() - 7 * 86400000).all();
  for (const o of late.results) { try { await syncFromFz(env, o, await fzGetOrder(env, o.fz_order_id)); } catch (e) { /* повторим */ } }
  // долгие заказы (>10 мин) — сообщаем один раз
  const stale = await env.DB.prepare(
    "SELECT id, pkg_label FROM orders WHERE status='processing' AND confirmed_at < ? AND confirmed_at > ? AND fail_reason NOT LIKE '%[stale]%'"
  ).bind(Date.now() - 10 * 60000, Date.now() - 86400000).all();
  for (const s of stale.results) {
    await env.DB.prepare("UPDATE orders SET fail_reason = fail_reason || ' [stale]' WHERE id = ?").bind(s.id).run();
    await notify(env, `⏳ Заказ ${s.id} (${s.pkg_label}) обрабатывается дольше 10 минут. Проверьте его в кабинете FazerCards.`);
  }
  // заказы из Telegram-бота: через 30 минут пишем клиенту с кнопками возврата (один раз)
  try {
    const slow = await env.DB.prepare("SELECT id, pkg_label, tg_chat, user_id FROM orders WHERE status='processing' AND tg_chat IS NOT NULL AND tg_chat != 0 AND confirmed_at < ? AND confirmed_at > ? AND fail_reason NOT LIKE '%[wait30]%' AND method NOT IN ('promo','Для себя')").bind(Date.now() - REFUND_WAIT_MS, Date.now() - 86400000).all();
    for (const w of slow.results) {
      await env.DB.prepare("UPDATE orders SET fail_reason = fail_reason || ' [wait30]' WHERE id = ?").bind(w.id).run();
      await send(env, w.tg_chat, `⏳ <b>Заказ ${esc(w.id)} долго обрабатывается</b>\n${esc(w.pkg_label)}\n\nЗаказ долго обрабатывается у исполнителя из-за многочисленных заказов. С высокой вероятностью заказ будет выполнен, но это может занять до нескольких часов. Если не хотите ждать, выберите способ возврата средств. Спасибо за понимание!`,
        { reply_markup: { inline_keyboard: [[{ text: '💰 Вернуть на баланс', callback_data: 'rfb:' + w.id }], [{ text: '🏦 Вернуть на реквизиты оплаты', callback_data: 'rfq:' + w.id }]] } });
    }
  } catch (e) { /* не критично */ }
  return n;
}

export async function refreshOrder(env, id) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (!o.fz_order_id) return { error: 'У заказа нет номера FazerCards', status: 409 };
  const fz = await fzGetOrder(env, o.fz_order_id);
  await syncFromFz(env, o, fz);
  return { ok: true, fz_status: fz.status };
}

// Промокод освобождаем, когда промо-заказ не выдан (код снова можно использовать)
async function releasePromo(env, orderId) {
  try { const r = await env.DB.prepare("UPDATE promo_codes SET used_at = 0, order_id = '' WHERE order_id = ?").bind(orderId).run(); return r.meta.changes > 0; } catch (e) { return false; }
}
// Кнопка «В чёрный список» в админке: блокируем телефон заказа (последние 9 цифр), как проверяет createOrder
export async function blacklistOrder(env, id) {
  const o = await env.DB.prepare('SELECT phone FROM orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  const v = String(o.phone || '').replace(/\D/g, '').slice(-9);
  if (v.length < 9) return { error: 'У заказа нет телефона', status: 409 };
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS blacklist (kind TEXT NOT NULL, value TEXT NOT NULL, reason TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL, PRIMARY KEY (kind, value))').run();
  await env.DB.prepare("INSERT OR IGNORE INTO blacklist (kind, value, reason, created_at) VALUES ('phone', ?, ?, ?)").bind(v, 'из админки, заказ ' + id, Date.now()).run();
  return { ok: true };
}

// ---------- чёрный список телефонов (админка: смотреть, проверять, добавлять, убирать) ----------
const BL_DDL = 'CREATE TABLE IF NOT EXISTS blacklist (kind TEXT NOT NULL, value TEXT NOT NULL, reason TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL, PRIMARY KEY (kind, value))';
const blPhone = v => String(v || '').replace(/\D/g, '').slice(-9);
export async function listBlacklist(env) {
  await env.DB.prepare(BL_DDL).run();
  const { results } = await env.DB.prepare("SELECT value, reason, created_at FROM blacklist WHERE kind = 'phone' ORDER BY created_at DESC LIMIT 500").all();
  return { items: results || [] };
}
export async function addBlacklist(env, b) {
  const v = blPhone(b && b.phone);
  if (v.length < 9) return { error: 'Введите номер полностью (9 цифр, например 777 090 210)', status: 400 };
  await env.DB.prepare(BL_DDL).run();
  const reason = String((b && b.reason) || '').replace(/[<>]/g, ' ').trim().slice(0, 200) || 'добавлен вручную';
  await env.DB.prepare("INSERT OR REPLACE INTO blacklist (kind, value, reason, created_at) VALUES ('phone', ?, ?, ?)").bind(v, reason, Date.now()).run();
  return { ok: true, value: v };
}
export async function removeBlacklist(env, b) {
  const v = blPhone(b && b.value);
  if (v.length < 9) return { error: 'Неверный номер', status: 400 };
  await env.DB.prepare(BL_DDL).run();
  const r = await env.DB.prepare("DELETE FROM blacklist WHERE kind = 'phone' AND value = ?").bind(v).run();
  return r.meta && r.meta.changes ? { ok: true } : { error: 'Номера нет в списке', status: 404 };
}

export async function markRefunded(env, id) {
  const o = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (o.status !== 'refund_due') return { error: 'Возврат не требуется (статус: ' + o.status + ')', status: 409 };
  await setStatus(env, id, { status: 'refunded' });
  await releasePromo(env, id);
  return { ok: true };
}
// Возврат на баланс сайта по решению админа: заказ завис (processing), нужен ручной разбор (manual) или ждёт возврата (refund_due).
// Статус 'balance' в финансы не попадает (там только delivered). Зачисление идемпотентно: повторное нажатие деньги не удвоит.

// Сначала закрываем заказ (только если статус не изменился), потом двигаем деньги
async function claim(env, o, to, note = '') {
  const r = await env.DB.prepare('UPDATE orders SET status = ?, fail_reason = ?, finished_at = ?, updated_at = ? WHERE id = ? AND status = ?').bind(to, ((o.fail_reason || '') + note).trim().slice(0, 300), Date.now(), Date.now(), o.id, o.status).run();
  return r.meta.changes > 0;
}
export async function refundToBalance(env, id) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (!['processing', 'manual', 'refund_due'].includes(o.status)) return { error: 'Нельзя вернуть на баланс (статус: ' + o.status + ')', status: 409 };
  if (!(await orderPaid(env, o))) return { error: 'Оплата по этому заказу не найдена: возвращать нечего. Нажмите «Отказать»', status: 402 };
  if (!(await ownerForOrder(env, o))) return { error: 'У заказа нет аккаунта (гость): баланс положить некуда. Верните деньги вручную и нажмите «Деньги возвращены»', status: 409 };
  if (!(await claim(env, o, 'balance', ' [возврат на баланс админом]'))) return { error: 'Заказ только что изменился, проверьте его ещё раз', status: 409 };
  await refundOrderToWallet(env, o);
  await tgNotifyOrder(env, id, 'balance');
  await releasePromo(env, id);
  return { ok: true };
}
export async function markManualDone(env, id) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (!['manual', 'new'].includes(o.status)) return { error: 'Нельзя (статус: ' + o.status + ')', status: 409 };
  if (!(await orderPaid(env, o))) return { error: 'Оплата не найдена: заказ нельзя отметить выданным', status: 402 };
  await setStatus(env, id, { status: 'delivered', finished_at: Date.now() });
  await sendOrderMail(env, id, 'delivered', gameTitle);
  await tgNotifyOrder(env, id, 'delivered');
  return { ok: true };
}
export async function cancelOrder(env, id) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(id).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (!['new', 'manual'].includes(o.status)) return { error: 'Нельзя отменить (статус: ' + o.status + ')', status: 409 };
  if (await orderPaid(env, o)) { // клиент заплатил: отказ = деньги сразу на его баланс (нет аккаунта — вернуть вручную)
    const back = !!(await ownerForOrder(env, o));
    if (!(await claim(env, o, back ? 'balance' : 'refund_due'))) return { error: 'Заказ только что изменился, проверьте его ещё раз', status: 409 };
    if (back) await refundOrderToWallet(env, o);
    await tgNotifyOrder(env, id, back ? 'balance' : 'refund');
    return { ok: true, note: back ? 'деньги возвращены на баланс клиента' : 'верните клиенту деньги вручную' };
  }
  await setStatus(env, id, { status: 'cancelled', finished_at: Date.now() });
  await releasePromo(env, id);
  await tgNotifyOrder(env, id, 'cancelled');
  return { ok: true };
}

// Вебхук FazerCards: подпись X-Webhook-Signature: sha256=<hex HMAC-SHA256 тела>
export async function handleWebhook(env, rawBody, sigHeader) {
  if (!env.FAZERCARDS_WEBHOOK_SECRET) return { error: 'webhook secret не задан', status: 503 };
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.FAZERCARDS_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const hex = [...mac].map(x => x.toString(16).padStart(2, '0')).join('');
  const got = String(sigHeader || '').replace(/^sha256=/, '');
  if (got.length !== hex.length) return { error: 'bad signature', status: 401 };
  let r = 0; for (let i = 0; i < hex.length; i++) r |= hex.charCodeAt(i) ^ got.charCodeAt(i);
  if (r) return { error: 'bad signature', status: 401 };
  let ev; try { ev = JSON.parse(rawBody); } catch (e) { return { error: 'bad json', status: 400 }; }
  const ord = ev.order || ev.data || ev;
  const fzId = ord && (ord.id || ord.order_id);
  if (!fzId) return { ok: true };
  const o = await env.DB.prepare('SELECT * FROM orders WHERE fz_order_id = ?').bind(String(fzId)).first();
  if (!o) return { ok: true };
  // источник истины — сам заказ, перечитываем
  const fz = await fzGetOrder(env, String(fzId));
  await syncFromFz(env, o, fz);
  return { ok: true };
}

// ---------- чек клиента ----------
const MAX_RECEIPT_BYTES = 1500 * 1024;
export function sniffImage(u8) {
  if (u8.length > 3 && u8[0] === 0xFF && u8[1] === 0xD8 && u8[2] === 0xFF) return 'image/jpeg';
  if (u8.length > 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4E && u8[3] === 0x47) return 'image/png';
  if (u8.length > 12 && u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return 'image/webp';
  return '';
}
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(str) { const s = atob(str); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }

// POST /api/orders/:id/receipt — публично, тело = картинка (jpeg/png/webp)
export async function saveReceipt(env, id, buf, opts = {}) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(clean(id, 20)).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (!['new', 'manual'].includes(o.status)) return { error: 'Заказ уже обработан', status: 409 };
  const u8 = new Uint8Array(buf);
  if (!u8.length) return { error: 'Пустой файл' };
  if (u8.length > MAX_RECEIPT_BYTES) return { error: 'Файл слишком большой (макс. 1,5 МБ)', status: 413 };
  const mime = sniffImage(u8);
  if (!mime) return { error: 'Нужна картинка: JPG, PNG или WebP' };
  const now = Date.now();
  const first = !o.receipt_at;
  await env.DB.batch([
    env.DB.prepare('INSERT OR REPLACE INTO receipts (order_id,mime,data,bytes,created_at) VALUES (?,?,?,?,?)').bind(o.id, mime, b64(u8), u8.length, now),
    env.DB.prepare('UPDATE orders SET receipt_at = ?, updated_at = ? WHERE id = ?').bind(now, now, o.id),
  ]);
  const cat = catEntry(o.region, o.pkg);
  const auto = !!(cat && cat.cost <= MAX_AUTO_COST_USD) && o.status === 'new';
  const text = alertText(o, cat, auto, true);
  if (first && !opts.silent) { // повторная загрузка чека не плодит уведомления
    await defer(env, (async () => {
      const sent = await notifyPhoto(env, u8, mime, text, adminButtons(o));
      if (sent !== true) await notify(env, text + '\n(чек не пришёл фото)', adminButtons(o));
    })());
  }
  return { ok: true };
}

// GET /api/admin/orders/:id/receipt
export async function getReceipt(env, id) {
  const r = await env.DB.prepare('SELECT mime, data FROM receipts WHERE order_id = ?').bind(clean(id, 20)).first();
  return r ? { mime: r.mime, bytes: unb64(r.data) } : null;
}

// POST /api/orders/:id/notify — запасной путь: клиент не смог приложить чек и отправляет заказ через WhatsApp.
// Шлёт обычное уведомление один раз (receipt_at = -1 — «уведомлено без чека»).
export async function notifyWithoutReceipt(env, id) {
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(clean(id, 20)).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (!['new', 'manual'].includes(o.status) || o.receipt_at) return { ok: true };
  await env.DB.prepare('UPDATE orders SET receipt_at = -1, updated_at = ? WHERE id = ?').bind(Date.now(), o.id).run();
  const cat = catEntry(o.region, o.pkg);
  await notify(env, alertText(o, cat, !!(cat && cat.cost <= MAX_AUTO_COST_USD) && o.status === 'new', false), adminButtons(o));
  return { ok: true };
}

// ---------- запрос возврата, если заказ долго у исполнителя ----------
// Клиент через 30 минут может запросить возврат на баланс сайта или на реквизиты оплаты. Деньги не двигаются сами:
// владелец сначала отменяет заказ у поставщика, потом нажимает кнопку в Telegram. Если заказ выдался раньше, возврат отклоняется.
export const REFUND_WAIT_MS = 30 * 60000;
let refundCols = false;
async function ensureRefundCols(env) {
  if (refundCols) return;
  for (const c of ['refund_req TEXT', 'refund_req_at INTEGER']) { try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN ' + c).run(); } catch (e) { /* уже есть */ } }
  refundCols = true;
}
export async function requestRefund(env, id, secret, sub, choice, tgChat = 0) {
  await ensureRefundCols(env);
  if (!['balance', 'requisites'].includes(choice)) return { error: 'Выберите способ возврата' };
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(clean(id, 20)).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (!((secret && safeEq(secret, o.secret)) || (sub && o.user_id && String(o.user_id) === String(sub)) || (tgChat && o.tg_chat && String(o.tg_chat) === String(tgChat)))) return { error: 'Нет доступа к заказу. Откройте его в том браузере или аккаунте, где оформляли.', status: 403 };
  if (o.status !== 'processing') return { error: o.status === 'delivered' ? 'Заказ уже выполнен' : 'Возврат сейчас недоступен', status: 409 };
  if (!o.confirmed_at || Date.now() - o.confirmed_at < REFUND_WAIT_MS) return { error: 'Возврат станет доступен через 30 минут после оплаты', status: 409 };
  if (o.method === 'promo' || o.method === 'Для себя') return { error: 'Для этого заказа возврат не нужен', status: 409 };
  if (o.method === 'Баланс' && choice === 'requisites') return { error: 'Заказ оплачен с баланса сайта: вернём туда же. Выберите «На баланс».', status: 409 };
  if (choice === 'balance' && !o.user_id && !o.tg_chat) return { error: 'Для возврата на баланс войдите в аккаунт, с которого оформляли заказ, или выберите возврат на реквизиты', status: 409 };
  if (o.refund_req === 'balance' || o.refund_req === 'requisites') return { ok: true, refund_req: o.refund_req };
  const upd = await env.DB.prepare("UPDATE orders SET refund_req = ?, refund_req_at = ?, updated_at = ? WHERE id = ? AND status = 'processing'").bind(choice, Date.now(), Date.now(), o.id).run();
  if (!upd.meta.changes) return { error: 'Возврат сейчас недоступен', status: 409 };
  const way = choice === 'balance' ? '💰 на баланс сайта' : '🏦 на реквизиты, с которых оплачено (' + (o.method || '—') + ')';
  const row = [{ text: choice === 'balance' ? '💰 Вернуть на баланс' : '🏦 Вернуть на реквизиты', callback_data: (choice === 'balance' ? 'rb:' : 'rq:') + o.id }, { text: '✅ Заказ выполнен, отказать', callback_data: 'rx:' + o.id }];
  notify(env, `↩️ Запрос возврата по заказу ${o.id}\n${orderCard(o)}\nЖдёт у исполнителя: ${Math.round((Date.now() - o.confirmed_at) / 60000)} мин\nКлиент просит вернуть ${way}.\n\nСначала отмените заказ у поставщика, потом нажмите кнопку. Если заказ уже выдан, нажмите «отказать».`, { inline_keyboard: [row] });
  return { ok: true, refund_req: choice };
}
// Решение владельца по запросу: rb — на баланс, rq — на реквизиты (дальше вручную), rx — отказ (заказ выполнен)
export async function refundRequestAction(env, act, id) {
  await ensureRefundCols(env);
  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(clean(id, 20)).first();
  if (!o) return { error: 'Заказ не найден', status: 404 };
  if (act === 'rx') {
    if (!['processing', 'delivered'].includes(o.status)) return { error: 'Уже решено (статус: ' + o.status + ')', status: 409 };
    await env.DB.prepare("UPDATE orders SET refund_req = 'declined', updated_at = ? WHERE id = ?").bind(Date.now(), o.id).run();
    if (o.tg_chat) await send(env, o.tg_chat, `ℹ️ <b>Заказ ${esc(o.id)} уже выполнен у исполнителя</b>\nПоэтому возврат невозможен. Заказ скоро поступит в игру. Спасибо за понимание!`);
    return { ok: true };
  }
  if (o.status === 'delivered') return { error: 'Заказ уже выполнен: возврат не делайте, нажмите «отказать»', status: 409 };
  if (act === 'rb') {
    const r = await refundToBalance(env, o.id);
    if (r.error) return r;
    await env.DB.prepare("UPDATE orders SET refund_req = '', updated_at = ? WHERE id = ?").bind(Date.now(), o.id).run();
    return { ok: true };
  }
  if (act === 'rq') {
    if (!['processing', 'manual'].includes(o.status)) return { error: 'Нельзя (статус: ' + o.status + ')', status: 409 };
    await setStatus(env, o.id, { status: 'refund_due', fail_reason: ((o.fail_reason || '') + ' [возврат на реквизиты по запросу клиента]').trim().slice(0, 300), finished_at: Date.now() });
    await tgNotifyOrder(env, o.id, 'refund');
    return { ok: true };
  }
  return { error: 'Неизвестное действие' };
}
