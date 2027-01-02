// Оплата через Finik (QR / банковские приложения). Клиент платит на странице Finik, мы получаем подписанный вебхук
// и сами подтверждаем заказ. Документация: https://www.finik.kg/documentation/web-sdk/
// Секреты Cloudflare: FINIK_API_KEY, FINIK_PRIVATE_KEY (PEM), FINIK_PUBLIC_KEY (PEM от Finik, для проверки вебхуков),
// FINIK_ACCOUNT_ID, FINIK_QR_NAME; необязательно: FINIK_BASE (адрес API, по умолчанию боевой), FINIK_FEE_PCT (комиссия, по умолчанию 0.02).
import { createOrder, confirmOrder, orderCard, adminButtons } from './orders.js';
import { marketHint } from './competitors.js';
import { notify } from './notify.js';
import { send } from './tgapi.js';
import { handleTopupPayment } from './wallet.js';
import { credit, ownerForOrder, tellOwner } from './ledger.js';

const PROD_BASE = 'https://api.acquiring.averspay.kg';
const SITE = 'https://diamond.kg/';
export const PAY_MIN = 30;   // сколько минут действует ссылка на оплату
export const finikReady = env => !!(env.FINIK_API_KEY && env.FINIK_PRIVATE_KEY && env.FINIK_ACCOUNT_ID && env.FINIK_PUBLIC_KEY);
const enc = new TextEncoder();

// ---------- подпись (RSA-SHA256, base64) ----------
// Подписываемая строка: метод (в нижнем регистре), путь, "host:<Host>&x-api-*:<значения по алфавиту>", query (если есть), тело JSON с отсортированными ключами верхнего уровня
export function canonical({ method, path, headers, query, body }) {
  const h = {}; for (const k of Object.keys(headers)) h[k.toLowerCase()] = headers[k];
  if (!h.host) throw new Error('Host required');
  const hs = ['host:' + h.host, ...Object.keys(h).filter(k => k.startsWith('x-api-')).sort().map(k => k + ':' + h[k])].join('&');
  const parts = [String(method).toLowerCase(), decodeURI(path || ''), hs];
  const qk = Object.keys(query || {}).sort();
  if (qk.length) parts.push(qk.map(k => encodeURI(decodeURI(k)) + '=' + encodeURI(decodeURI(query[k] == null ? '' : query[k]))).join('&'));
  let b = '';
  if (body) { const sorted = {}; Object.entries(body).sort((x, y) => x[0].localeCompare(y[0])).forEach(([k, v]) => { sorted[k] = v; }); b = JSON.stringify(sorted); }
  parts.push(b);
  return parts.join('\n');
}
const lenBytes = n => n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255];
const der = (tag, bytes) => { const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes); return Uint8Array.from([tag, ...lenBytes(b.length), ...b]); };
const cat = (...a) => { const o = new Uint8Array(a.reduce((s, x) => s + x.length, 0)); let p = 0; a.forEach(x => { o.set(x, p); p += x.length; }); return o; };
const ALG = Uint8Array.from([0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00]); // rsaEncryption + NULL
function pemBytes(pem) { const m = String(pem).replace(/\\n/g, '\n'); const body = m.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''); return { bytes: Uint8Array.from(atob(body), c => c.charCodeAt(0)), pkcs1: /BEGIN RSA/.test(m) }; }
const pkcs8 = pkcs1 => der(0x30, cat(Uint8Array.from([2, 1, 0]), ALG, der(0x04, pkcs1)));
const spki = pkcs1 => der(0x30, cat(ALG, der(0x03, cat(Uint8Array.from([0]), pkcs1))));
async function importPriv(pem) { const { bytes, pkcs1 } = pemBytes(pem); return crypto.subtle.importKey('pkcs8', pkcs1 ? pkcs8(bytes) : bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']); }
async function importPub(pem) { const { bytes, pkcs1 } = pemBytes(pem); return crypto.subtle.importKey('spki', pkcs1 ? spki(bytes) : bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']); }
const b64 = u8 => { let s = ''; u8.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); };
export async function signData(privPem, data) { return b64(new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', await importPriv(privPem), enc.encode(data)))); }
export async function verifyData(pubPem, data, sig) {
  try { return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await importPub(pubPem), Uint8Array.from(atob(String(sig)), c => c.charCodeAt(0)), enc.encode(data)); } catch (e) { return false; }
}

// ---------- создание платежа ----------
// Возвращает адрес страницы оплаты Finik (HTTP 302 → Location)
export async function createFinikPayment(env, o, redirectUrl) {
  // Имя QR в приложении банка: «diamond.kg». Если Finik не принял точку в имени (ошибка 4xx), повторяем с «diamondkg»
  const names = env.FINIK_QR_NAME ? [env.FINIK_QR_NAME] : ['diamond.kg', 'diamondkg'];
  let r;
  for (const nm of names) {
    r = await createFinikPaymentNamed(env, o, redirectUrl, nm);
    if (!r.error || !/ошибка 4\d\d|name|имя/i.test(r.error)) return r;
  }
  return r;
}
async function createFinikPaymentNamed(env, o, redirectUrl, qrName) {
  const base = (env.FINIK_BASE || PROD_BASE).replace(/\/+$/, ''), path = '/v1/payment', host = new URL(base).host;
  const body = {
    Amount: Number(o.price_kgs), CardType: 'FINIK_QR', PaymentId: o.id, RedirectUrl: redirectUrl, Lang: 'ru',
    Data: {
      accountId: env.FINIK_ACCOUNT_ID, name_en: qrName,
      webhookUrl: (env.origin || '') + '/api/finik/webhook', description: String(o.pkg_label || o.pkg || 'Заказ').slice(0, 100) + ' · ' + o.id,
      endDate: Date.now() + PAY_MIN * 60 * 1000,   // ссылка живёт 30 минут: столько же клиент может оплатить из «Моих заказов»
    },
  };
  const ts = String(Date.now()), headers = { Host: host, 'x-api-key': env.FINIK_API_KEY, 'x-api-timestamp': ts };
  const signature = await signData(env.FINIK_PRIVATE_KEY, canonical({ method: 'POST', path, headers, body }));
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.FINIK_API_KEY, 'x-api-timestamp': ts, signature }, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(15000) });
  if (res.status === 302 || res.status === 301) { const loc = res.headers.get('location'); if (/^https:\/\//.test(loc || '')) return { url: loc }; }
  let msg = ''; try { const j = await res.json(); msg = j.ErrorMessage || ''; } catch (e) { /* не JSON */ }
  return { error: 'Finik: ' + (msg || ('ошибка ' + res.status)).slice(0, 150), status: 502 };
}

let ready = false;
async function ensure(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS finik_payments (tx_id TEXT PRIMARY KEY, order_id TEXT NOT NULL, amount REAL NOT NULL, status TEXT, created_at INTEGER NOT NULL)').run();
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN fee_kgs REAL NOT NULL DEFAULT 0').run(); } catch (e) { /* уже есть */ }
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN pay_url TEXT').run(); } catch (e) { /* уже есть */ }
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN pay_exp INTEGER').run(); } catch (e) { /* уже есть */ }
  ready = true;
}

// POST /api/orders/finik — как обычный заказ, но сразу возвращает ссылку на оплату
export async function startFinikOrder(env, ip, b, userId, opts) {
  if (!finikReady(env)) return { error: 'Оплата через Finik пока не включена', status: 503 };
  await ensure(env);
  const r = await createOrder(env, ip, { ...b, method: 'Finik', deferNotify: true }, userId, opts);
  if (r.error) return r;
  const o = await env.DB.prepare('SELECT id, pkg, pkg_label, price_kgs FROM orders WHERE id = ?').bind(r.id).first();
  const back = SITE + '?order=' + encodeURIComponent(r.id) + '&s=' + encodeURIComponent(r.secret);
  const p = await createFinikPayment(env, o, back);
  if (p.error) {
    await env.DB.prepare("UPDATE orders SET status = 'cancelled', fail_reason = ?, updated_at = ? WHERE id = ? AND status IN ('new','manual')").bind(p.error, Date.now(), r.id).run();
    return p;
  }
  await env.DB.prepare('UPDATE orders SET pay_url = ?, pay_exp = ? WHERE id = ?').bind(p.url, Date.now() + PAY_MIN * 60 * 1000, r.id).run();
  return { id: r.id, secret: r.secret, url: p.url };
}

// POST /api/finik/webhook: Finik присылает подписанное уведомление при успешной оплате
export async function finikWebhook(env, req) {
  if (!env.FINIK_PUBLIC_KEY) return { status: 503, body: 'off' };
  const raw = await req.text(); let body; try { body = JSON.parse(raw); } catch (e) { return { status: 400, body: 'bad json' }; }
  const url = new URL(req.url), headers = {};
  req.headers.forEach((v, k) => { headers[k] = v; });
  const sig = headers.signature || '';
  const query = {}; url.searchParams.forEach((v, k) => { query[k] = v; });
  let ok = false;
  try { ok = await verifyData(env.FINIK_PUBLIC_KEY, canonical({ method: req.method, path: url.pathname, headers: { host: headers.host, ...Object.fromEntries(Object.entries(headers).filter(([k]) => k.startsWith('x-api-'))) }, query, body }), sig); } catch (e) { ok = false; }
  if (!ok) { console.log('finik webhook: bad signature'); return { status: 401, body: 'bad signature' }; }

  await ensure(env);
  const status = String(body.status || '').toLowerCase();
  if (!['success', 'succeeded'].includes(status)) return { status: 200, body: 'ignored' };
  // Finik подписывает вебхуки ВСЕХ магазинов одним ключом: подпись доказывает, что платёж настоящий, но не что деньги пришли нам.
  // Поэтому сверяем счёт получателя. Поле приходит всегда (проверено на DK-2563, 28.12.2026): без него оплату не засчитываем.
  const acc = body.data && body.data.accountId;
  if (!env.FINIK_ACCOUNT_ID || String(acc || '').trim() !== String(env.FINIK_ACCOUNT_ID).trim()) {
    await notify(env, `🛑 Finik: платёж ${Number(body.amount) || 0} сом (№${String((body.fields || {}).paymentId || '?').slice(0, 20)}) ${acc ? 'пришёл на ЧУЖОЙ счёт' : 'без номера счёта получателя'}. Заказ не выдан, баланс не пополнен. Если это ваш обычный платёж, сразу напишите Клоду.`);
    return { status: 200, body: 'foreign account' };
  }
  const f = body.fields || {}, orderId = String(f.paymentId || '').slice(0, 20), tx = String(body.transactionId || body.id || '');
  if (!orderId || !tx) return { status: 200, body: 'no ids' };
  const ins = await env.DB.prepare('INSERT OR IGNORE INTO finik_payments (tx_id, order_id, amount, status, created_at) VALUES (?,?,?,?,?)').bind(tx, orderId, Number(body.amount) || 0, status, Date.now()).run();
  if (!ins.meta.changes) {
    // повтор вебхука: обычно просто игнорируем, но если в прошлый раз выдача по какой-то причине не прошла
    // (заказ так и остался «new») — пользуемся этим повтором, чтобы довыдать, а не молчать до следующего сбоя
    if (await handleTopupPayment(env, orderId, Number(body.amount) || 0, tx, true)) return { status: 200, body: 'duplicate' };
    const oo = await env.DB.prepare('SELECT status FROM orders WHERE id = ?').bind(orderId).first().catch(() => null);
    if (oo && oo.status === 'new') {
      const r = await confirmOrder(env, orderId);
      if (r.error && !r.hold) await notify(env, `⚠️ Заказ ${orderId}: повторный вебхук Finik — выдача всё ещё не удаётся (${r.error}).`);
    }
    return { status: 200, body: 'duplicate' };
  }

  // пополнение баланса (PaymentId вида TU********)
  if (await handleTopupPayment(env, orderId, Number(body.amount) || 0, tx)) return { status: 200, body: 'ok' };

  const o = await env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first();
  if (!o) { await notify(env, `⚠️ Finik: пришла оплата ${body.amount} сом по неизвестному заказу ${orderId} (транзакция ${tx}). Проверьте в кабинете Finik.`); return { status: 200, body: 'ok' }; }
  const paid = Number(body.amount) || 0;
  if (paid + 0.001 < o.price_kgs) { await notify(env, `⚠️ Finik: заказ ${o.id} оплачен не полностью: ${paid} из ${o.price_kgs} сом. Заказ НЕ выдан, разберитесь вручную.`); return { status: 200, body: 'ok' }; }
  const was = await env.DB.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM finik_payments WHERE order_id = ? AND tx_id != ?').bind(o.id, tx).first();
  const owner = !['new', 'manual'].includes(o.status) || was.s + 0.01 >= o.price_kgs ? await ownerForOrder(env, o) : null;
  if (owner) { // заказ уже закрыт или оплачен раньше: деньги клиента не теряем, кладём на баланс
    const r = await credit(env, owner, paid, 'refund', 'FP' + tx, 'Лишняя оплата · заказ ' + o.id);
    await notify(env, `💳 Finik: ${paid} сом по заказу ${o.id} (статус «${o.status}») пришли лишними, зачислил на баланс клиента.`);
    await tellOwner(env, owner, `💰 Оплата ${paid} сом по заказу ${o.id} пришла, когда он уже был закрыт. Деньги на вашем балансе: ${r.balance} сом.`);
    return { status: 200, body: 'ok' };
  }
  const fee = Math.round(o.price_kgs * Number(env.FINIK_FEE_PCT || 0.02) * 100) / 100;
  await env.DB.prepare('UPDATE orders SET fee_kgs = ?, updated_at = ? WHERE id = ?').bind(fee, Date.now(), o.id).run();

  if (o.status === 'new') {
    await notify(env, `💳 Заказ ${o.id} оплачен (Finik)\n${orderCard({ ...o, fee_kgs: fee })}\n⏳ Выдаю автоматически.`);
    const r = await confirmOrder(env, o.id);
    if (r.error && !r.hold) await notify(env, `⚠️ Заказ ${o.id} оплачен, но авто-выдача не удалась: ${r.error}. Выдайте вручную и нажмите кнопку под заказом.`);
  } else {
    { const oo = { ...o, fee_kgs: fee }; await notify(env, `💳 Finik: заказ ${o.id} оплачен, статус «${o.status}»\n${orderCard(oo)}${marketHint(oo).text}\n${o.status === 'manual' ? 'Выдайте вручную и нажмите «Выдано вручную».' : 'Авто-выдача невозможна: выдайте вручную или верните деньги.'}`, adminButtons(oo)); }
  }
  return { status: 200, body: 'ok' };
}

// Из cron: неоплаченные заказы Finik старше 35 минут отменяем (ссылка на оплату живёт 30 минут)
export async function cleanupFinik(env) {
  if (!finikReady(env)) return;
  await ensure(env);
  const where = "method = 'Finik' AND status IN ('new','manual') AND created_at < ? AND COALESCE(pay_exp,0) < " + (Date.now() - 300000) + " AND NOT EXISTS (SELECT 1 FROM finik_payments p WHERE p.order_id = orders.id)";
  const lim = Date.now() - (PAY_MIN + 5) * 60 * 1000;
  let tg = [];
  try { tg = (await env.DB.prepare('SELECT id, tg_chat FROM orders WHERE ' + where + ' AND tg_chat IS NOT NULL AND tg_chat != 0').bind(lim).all()).results; } catch (e) { /* не критично */ }
  await env.DB.prepare("UPDATE orders SET status = 'cancelled', fail_reason = 'Не оплачен в Finik', updated_at = ? WHERE " + where).bind(Date.now(), lim).run();
  // клиентам из Telegram-бота: один раз сообщаем, что счёт отменён (заказ уже cancelled, повторно не выберется)
  for (const o of tg) {
    try {
      await send(env, o.tg_chat, '⏳ <b>Время на оплату вышло, счёт отменён.</b>\n\nЕсли ты уже оплатил — платёж зачтётся автоматически в ближайшие минуты.\nЕсли нет — начни оплату заново.',
        { reply_markup: { inline_keyboard: [[{ text: '🛒 Оформить заново', callback_data: 'games', style: 'success' }]] } });
    } catch (e) { /* не критично */ }
  }
}

// Из cron: защита от сбоя при обработке вебхука (инцидент 28.12.2026, DK-2543 — оплата пришла, finik_payments записан,
// но заказ остался в «new»: редкий сбой между подтверждением оплаты и выдачей, причина не установлена).
// Минута форы — обычный путь (вебхук → confirmOrder) успевает отработать сам, сюда попадают только зависшие.
export async function retryStuckFinikOrders(env) {
  if (!finikReady(env)) return;
  await ensure(env);
  const { results } = await env.DB.prepare(
    `SELECT o.id FROM orders o JOIN (SELECT order_id, SUM(amount) AS paid FROM finik_payments GROUP BY order_id) f ON f.order_id = o.id
     WHERE o.method = 'Finik' AND o.status = 'new' AND f.paid + 0.01 >= o.price_kgs AND o.created_at < ?1
     UNION ALL
     SELECT o.id FROM orders o JOIN (SELECT ref, -SUM(amount) AS paid FROM wallet_tx GROUP BY ref) w ON w.ref = o.id
     WHERE o.method = 'Баланс' AND o.status = 'new' AND COALESCE(o.fail_reason,'') = '' AND w.paid >= ROUND(o.price_kgs) AND o.created_at < ?1`
  ).bind(Date.now() - 60000).all(); // «Баланс» (с 02.01.2027, DK-2795): только без причины отказа, иначе решает владелец кнопкой
  for (const row of results || []) {
    const r = await confirmOrder(env, row.id);
    if (r.hold) continue; // придержан, владельцу уже написали
    if (r.error) await env.DB.prepare("UPDATE orders SET fail_reason = ? WHERE id = ? AND method = 'Баланс' AND status = 'new' AND COALESCE(fail_reason,'') = ''").bind(String(r.error).slice(0, 250), row.id).run(); // чтобы не писать каждую минуту
    await notify(env, r.error
      ? `⚠️ Заказ ${row.id}: оплата была, но выдача зависла — авто-восстановление тоже не удалось (${r.error}). Проверьте вручную.`
      : `🔁 Заказ ${row.id}: оплата была, но выдача зависла — довыдал автоматически по защите от сбоев.`);
  }
}
