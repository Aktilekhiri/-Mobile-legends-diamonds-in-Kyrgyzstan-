// diamond.kg — API каталога аккаунтов (Cloudflare Worker + D1)

const ALLOWED_ORIGINS = ['https://diamond.kg', 'https://www.diamond.kg'];
import { checkBalance } from './balance.js';
import { indgmWebhook } from './indgm.js';
import { ensureUsersTable, loginWithGoogle, getMe, saveContact, listMyOrders, userFromRequest } from './auth.js';
import { maybeSendReport } from './report.js';
import { ipaccRemind } from './ipacc.js';
import { maybeSendWeekly, maybeRemindTaxes } from './finance.js';
import { handleTgUpdate, handleOrdersBotUpdate } from './tgbot.js';
import { getBanner } from './msgs.js';
import { tgApi, webhookSecret } from './tgapi.js';
import { defer, notify } from './notify.js';
import { loadCosts, refreshCosts } from './catalog.js';
import { checkPlayer } from './gamesdrop.js';
import { ensureMarket, cleanupDrafts, createOffer, addOfferPhoto, submitOffer, submitOfferReceipt } from './market.js';
import { createDeal, viewDeal, dealPaid, dealConfirm, dealProblem, remindDeals } from './deals.js';
import { startFinikOrder, finikWebhook, cleanupFinik, finikReady, retryStuckFinikOrders } from './finik.js';
import { loginWithTelegram, walletInfo, startTopup, startWalletOrder, makeLinkCode } from './wallet.js';
import { aiChat, aiReady } from './aichat.js';
import { SHOP } from './shop_data.js';
import { syncAvailability, offKeys, getAuto, withAuto, starsRate } from './avail.js';
import { postComment, listComments } from './acomments.js';
import { isBlockedIp, ipNet } from './blocklist.js';
import { wishInfo, addWish } from './wish.js';
import { hasReview, submitReview, listPublicReviews, reactToReview, reviewBonusInfo } from './reviews.js';
import { getOrderPublic, pollProcessing, handleWebhook, listRecentDeliveries, requestRefund } from './orders.js';

function cors(req) {
  const o = req.headers.get('Origin') || '';
  const h = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
  if (ALLOWED_ORIGINS.includes(o)) h['Access-Control-Allow-Origin'] = o;
  return h;
}
function json(req, data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...cors(req), ...extra },
  });
}
const err = (req, msg, status = 400) => json(req, { error: msg }, status);

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// ---------- помощники ----------
async function withPhotos(env, rows) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const { results } = await env.DB.prepare(
    `SELECT id, account_id FROM photos WHERE account_id IN (${ids.map(() => '?').join(',')}) ORDER BY pos, id`
  ).bind(...ids).all();
  const map = {};
  for (const p of results) (map[p.account_id] ||= []).push(p.id);
  return rows.map(r => ({ ...r, photos: map[r.id] || [] }));
}
function fromBase64(str) {
  const s = atob(str);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// ---------- роутер ----------
// Раз в 5 минут сами переподключаем webhooks обоих Telegram-ботов (после смены пароля секрет изменился, админки нет)
const WORKER_URL = 'https://mobile-legends-diamonds-in-kyrgyzstan.aktilek123z.workers.dev';
async function keepWebhooks(env) {
  if (new Date().getUTCMinutes() % 5 !== 2) return;
  for (const [tok, path] of [[env.TG_SHOP_BOT_TOKEN, '/api/tg/webhook'], [env.TELEGRAM_BOT_TOKEN, '/api/tg/orders-webhook']]) {
    if (!tok) continue;
    const wh = await tgApi(env, 'getWebhookInfo', {}, 10000, tok);
    const secret = await webhookSecret(env, tok === env.TELEGRAM_BOT_TOKEN ? ':orders' : '');
    if (tok === env.TELEGRAM_BOT_TOKEN) { await tgApi(env, 'setMyCommands', { commands: [{ command: 'menu', description: 'Админка' }, { command: 'orders', description: 'Заказы, где нужно действие' }, { command: 'today', description: 'Отчёт за день' }, { command: 'week', description: 'Финансы и план' }] }, 10000, tok); await tgApi(env, 'setChatMenuButton', { menu_button: { type: 'commands' } }, 10000, tok); }
    const r = await tgApi(env, 'setWebhook', { url: WORKER_URL + path, secret_token: secret, allowed_updates: ['message', 'callback_query'] }, 10000, tok);
    const bad = !r || !r.ok ? 'setWebhook: ' + ((r && r.description) || 'нет ответа') : (wh && wh.result && wh.result.last_error_message ? 'Telegram не может доставить: ' + wh.result.last_error_message : '');
    if (bad && new Date().getUTCMinutes() % 30 === 2) await notify(env, '🔧 Webhook ' + path + ': ' + bad);
  }
}

export default {
  async fetch(req, env0, ctx) {
    loadCosts(env0); await refreshCosts(env0);
    const env = Object.create(env0); env.ctx = ctx; // ctx нужен для фоновой отправки уведомлений
    const url = new URL(req.url);
    env.origin = url.origin; // нужен для публикации фото в канал
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const m = req.method;
    if (m === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
    // блокировка IP (сканеры/атаки): список пуст, пока не добавлен явно через blockIp()
    if (await isBlockedIp(env, req.headers.get('CF-Connecting-IP') || '')) return new Response('Forbidden', { status: 403, headers: cors(req) });
    // АВАРИЙНОЕ ОТКЛЮЧЕНИЕ (инцидент 13.12.2026): всё API закрыто, кроме вебхуков оплаты/поставщика/Telegram. Открыть: переменная SITE_ON=1 в Cloudflare.
    if (String(env0.SITE_ON || '') !== '1' && path.startsWith('/api') && !/^\/api\/(finik\/webhook|fz\/webhook|tg\/)/.test(path)) {
      return new Response(JSON.stringify({ error: 'Сайт временно на техническом обслуживании. Скоро вернёмся.' }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '1800', ...cors(req) } });
    }

    const len = req.headers.get('Content-Length');
    if (m === 'POST' && !path.endsWith('webhook') && Number(len) > 1600 * 1024) return err(req, 'Файл слишком большой', 413);
    try {
      // фото (публично, кэшируется навсегда — id не меняется)
      let mm = path.match(/^\/img\/(\d+)$/);
      if (mm && m === 'GET') {
        const p = await env.DB.prepare("SELECT p.mime, p.data FROM photos p JOIN accounts a ON a.id = p.account_id WHERE p.id = ? AND a.status != 'hidden'").bind(Number(mm[1])).first();
        if (!p) return new Response('Not found', { status: 404, headers: cors(req) });
        return new Response(fromBase64(p.data), {
          headers: { 'Content-Type': p.mime, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=31536000, immutable', ...cors(req) },
        });
      }

      // вход клиентов через Google
      if (path === '/api/auth/google' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const r = await loginWithGoogle(env, b.credential);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      if (path === '/api/auth/telegram' && m === 'POST') {
        const r = await loginWithTelegram(env, await req.json().catch(() => ({})));
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      if (path === '/api/me' && m === 'GET') {
        const sub = await userFromRequest(req, env);
        if (!sub) return err(req, 'Нужен вход', 401);
        const r = await getMe(env, sub);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      if (path === '/api/me/contact' && m === 'POST') {
        const sub = await userFromRequest(req, env);
        if (!sub) return err(req, 'Нужен вход', 401);
        const b = await req.json().catch(() => ({}));
        const r = await saveContact(env, sub, b.wa_phone);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      if (path === '/api/my/orders' && m === 'GET') {
        const sub = await userFromRequest(req, env);
        if (!sub) return err(req, 'Нужен вход', 401);
        return json(req, await listMyOrders(env, sub));
      }

      // ----- баннер сайта -----
      // Человеческий чат по заказу (clientThread/clientSend/clientImg/clientUnread) убран 28.12.2026
      // вместе с веб-админкой: отвечать там больше некому. Остался только ИИ-помощник (/api/chat)
      // и внешняя поддержка (WhatsApp/Telegram), которые не зависят от админки.
      if (path === '/api/banner' && m === 'GET') return json(req, await getBanner(env), 200, { 'Cache-Control': 'public, max-age=20' });

      // ----- баланс клиента (нужен вход через Google) -----
      if (path === '/api/review-bonus' && m === 'GET') { const sub = await userFromRequest(req, env); return json(req, sub ? await reviewBonusInfo(env, sub) : { amount: 0, available: false }); }
      if (path === '/api/wallet' && m === 'GET') {
        const sub = await userFromRequest(req, env);
        if (!sub) return err(req, 'Нужен вход', 401);
        return json(req, await walletInfo(env, sub));
      }
      if (path === '/api/wallet/topup' && m === 'POST') {
        const sub = await userFromRequest(req, env);
        if (!sub) return err(req, 'Нужен вход', 401);
        const b = await req.json().catch(() => ({}));
        const r = await startTopup(env, 'g:' + sub, b.amount, null);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r, 201);
      }
      if (path === '/api/wallet/tg-code' && m === 'POST') {
        const sub = await userFromRequest(req, env);
        if (!sub) return err(req, 'Нужен вход', 401);
        const r = await makeLinkCode(env, sub);
        return r.error ? err(req, r.error, r.status) : json(req, r);
      }
      if (path === '/api/orders/wallet' && m === 'POST') {
        const sub = await userFromRequest(req, env);
        if (!sub) return err(req, 'Нужен вход', 401);
        const b = await req.json().catch(() => ({}));
        const r = await startWalletOrder(env, req.headers.get('CF-Connecting-IP') || '', b, 'g:' + sub, sub);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r, 201);
      }

      // вход в админку ОТКЛЮЧЁН НАВСЕГДА (решение от 28.12.2026, после второго взлома за две недели):
      // веб-панели администратора больше нет — весь административный доступ только через Клода по его прямому доступу
      // к D1/FazerCards, не через сеть. Пароль и подбор больше не атакуются, потому что входить больше некуда.
      if (path === '/api/login' && m === 'POST') return err(req, 'Админка отключена', 410);

      // ----- заказы (публично) -----
      if (path === '/api/orders' && m === 'POST') {
        // заказ «перевёл сам, вот чек» закрыт 28.12.2026: им не пользовались с ноября, а владельцу так можно было подсунуть неоплаченный заказ
        return err(req, 'Оплатите заказ через QR или с баланса сайта. Обновите страницу.', 410);
      }
      // оплата через Finik: создаём заказ и возвращаем ссылку на страницу оплаты; вебхук подтверждает оплату сам
      if (path === '/api/orders/finik' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const uid = await userFromRequest(req, env);
        if (!uid) return err(req, 'Войдите через Google или Telegram, чтобы оформить заказ', 401);
        const r = await startFinikOrder(env, req.headers.get('CF-Connecting-IP') || '', b, uid);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r, 201);
      }
      // ИИ-чат: приём заказа в диалоге (история приходит с клиента, цены и оплата считаются на сервере)
      if (path === '/api/chat/status' && m === 'GET') return json(req, { enabled: aiReady(env), ai: aiReady(env), pay: finikReady(env) ? 'finik' : '' }, 200, { 'Cache-Control': 'public, max-age=60' });
      if (path === '/api/availability' && m === 'GET') return json(req, { off: await offKeys(env), promo: Object.fromEntries(Object.entries(await getAuto(env)).map(([k, v]) => [k, v[0]])) }, 200, { 'Cache-Control': 'public, max-age=60' });
      if (path === '/api/chat/catalog' && m === 'GET') { const off = new Set(await offKeys(env)); await getAuto(env); return json(req, { shop: SHOP.map(withAuto).map(g => ({ ...g, packs: g.packs.filter(p => !off.has(g.id + ':' + p.k)), ...(g.id === 'tgstars' ? { rate: starsRate() } : {}) })).filter(g => g.packs.length && !off.has(g.id + ':*')) }, 200, { 'Cache-Control': 'public, max-age=60' }); }
      if (path === '/api/chat' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const ip = req.headers.get('CF-Connecting-IP') || '';
        const r = await aiChat(env, { history: b.messages, ip, userId: await userFromRequest(req, env), channel: 'web', sid: String(b.sid || '').slice(0, 40), qa: true, orderId: String(b.order || '').slice(0, 20) });
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      if (path === '/api/finik/status' && m === 'GET') return json(req, { enabled: finikReady(env) }, 200, { 'Cache-Control': 'public, max-age=60' });
      if (path === '/api/finik/webhook' && m === 'POST') {
        const r = await finikWebhook(env, req);
        return new Response(r.body, { status: r.status });
      }
      if (path === '/api/check-id' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        // лимит в D1 (общий для всех инстансов): не более 40 проверок ID с IP за 10 минут, счётчик в promo_tries
        let cidBlock = false;
        try {
          const cwho = 'cid:' + ipNet(req.headers.get('CF-Connecting-IP')), cnow = Date.now();
          await env.DB.prepare('CREATE TABLE IF NOT EXISTS promo_tries (who TEXT NOT NULL, at INTEGER NOT NULL)').run();
          const ct = await env.DB.prepare('INSERT INTO promo_tries (who, at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM promo_tries WHERE who = ?1 AND at > ?3) < 40').bind(cwho, cnow, cnow - 600000).run();
          if (!ct.meta.changes) cidBlock = true;
          if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM promo_tries WHERE at < ?').bind(cnow - 86400000).run();
        } catch (e) { /* без таблицы не блокируем */ }
        const r = cidBlock ? { nick: null } : await checkPlayer(env, req.headers.get('CF-Connecting-IP') || 'anon', b);
        if (!cidBlock) try { // диагностика отмен: что отвечает проверка ID по играм (сам ID не хранится, только длина)
          await env.DB.prepare('CREATE TABLE IF NOT EXISTS check_id_log (ts INTEGER NOT NULL, game TEXT NOT NULL, outcome TEXT NOT NULL, idlen INTEGER NOT NULL)').run();
          await env.DB.prepare('INSERT INTO check_id_log (ts, game, outcome, idlen) VALUES (?,?,?,?)').bind(Date.now(), String(b.game || '').slice(0, 20), r && r.nick ? 'found' : (r && r.notfound ? 'notfound' : 'unknown'), String(b.playerId || '').replace(/\D/g, '').length).run();
          if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM check_id_log WHERE ts < ?').bind(Date.now() - 30 * 86400000).run();
        } catch (e) { /* лог не критичен */ }
        return json(req, r);
      }
      // промокоды розыгрыша убраны 28.12.2026 (вместе с веб-админкой): /api/promo/redeem больше нет
      mm = path.match(/^\/api\/orders\/([A-Z0-9-]{4,20})\/receipt$/);
      if (mm && m === 'POST') {
        return err(req, 'Чек не нужен: оплата через QR подтверждается сама', 410);
      }
      mm = path.match(/^\/api\/orders\/([A-Z0-9-]{4,20})\/refund-request$/);
      if (mm && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const r = await requestRefund(env, mm[1], String(b.s || ''), await userFromRequest(req, env), String(b.choice || ''));
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      mm = path.match(/^\/api\/orders\/([A-Z0-9-]{4,20})\/review$/);
      if (mm && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const r = await submitReview(env, mm[1], b, await userFromRequest(req, env));
        return r.error ? err(req, r.error, r.status || 400) : json(req, r, 201);
      }
      if (path === '/api/recent' && m === 'GET') {
        return json(req, await listRecentDeliveries(env, url.searchParams.get('game') || ''), 200, { 'Cache-Control': 'public, max-age=30' });
      }
      mm = path.match(/^\/api\/reviews\/([A-Za-z0-9]{4,40})\/react$/);
      if (mm && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const r = await reactToReview(env, req.headers.get('CF-Connecting-IP') || 'anon', mm[1], b);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      mm = path.match(/^\/api\/wish\/([a-z0-9]{3,20})$/);
      if (mm) {
        const ip = req.headers.get('CF-Connecting-IP') || 'anon', ua = (req.headers.get('User-Agent') || '').slice(0, 120);
        const r = m === 'POST' ? await addWish(env, mm[1], ip, ua, await req.json().catch(() => ({}))) : await wishInfo(env, mm[1], ip, ua);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      if (path === '/api/reviews' && m === 'GET') {
        return json(req, await listPublicReviews(env, url.searchParams.get('game') || '', url.searchParams.get('limit')), 200, { 'Cache-Control': 'public, max-age=60' });
      }
      mm = path.match(/^\/api\/orders\/([A-Z0-9-]{4,20})\/notify$/);
      if (mm && m === 'POST') {
        return err(req, 'Оплатите заказ через QR или с баланса сайта', 410);
      }
      mm = path.match(/^\/api\/orders\/([A-Z0-9-]{4,20})$/);
      if (mm && m === 'GET') {
        const o = await getOrderPublic(env, mm[1], url.searchParams.get('s'), await userFromRequest(req, env));
        if (o) o.reviewed = await hasReview(env, mm[1]);
        return o ? json(req, o) : err(req, 'Заказ не найден', 404);
      }
      // вебхук FazerCards (подпись проверяется внутри)
      if (path === '/api/fz/webhook' && m === 'POST') {
        const raw = await req.text();
        const r = await handleWebhook(env, raw, req.headers.get('X-Webhook-Signature'));
        return r.error ? err(req, r.error, r.status || 400) : json(req, { ok: true });
      }

      // вебхук INDGM (подпись HMAC проверяется внутри)
      if (path === '/api/webhooks/indgm' && m === 'POST') {
        const r = await indgmWebhook(env, req);
        return r.error ? err(req, r.error, r.status || 400) : json(req, { ok: true });
      }

      // вебхук Telegram-бота магазина (секрет проверяется по заголовку)
      if (path === '/api/tg/webhook' && m === 'POST') {
        if (!env.TG_SHOP_BOT_TOKEN || !safeEqual(req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', await webhookSecret(env))) return new Response('forbidden', { status: 403 });
        const u = await req.json().catch(() => null);
        if (u) await defer(env, handleTgUpdate(env, u));
        return new Response('ok');
      }

      // вебхук бота уведомлений (кнопки «Подтвердить/Отказать» под заказами)
      if (path === '/api/tg/orders-webhook' && m === 'POST') {
        if (!env.TELEGRAM_BOT_TOKEN || !safeEqual(req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', await webhookSecret(env, ':orders'))) return new Response('forbidden', { status: 403 });
        const u = await req.json().catch(() => null);
        if (u) await defer(env, handleOrdersBotUpdate(env, u));
        return new Response('ok');
      }

      // продажа аккаунтов через гаранта (публично; доступ к своему объявлению по секрету)
      if (path === '/api/market/offers' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const r = await createOffer(env, { ip: req.headers.get('CF-Connecting-IP') || '' }, b);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r, 201);
      }
      mm = path.match(/^\/api\/market\/offers\/(AC[A-Z0-9]{8})\/submit$/);
      if (mm && m === 'POST') {
        const r = await submitOffer(env, mm[1], url.searchParams.get('s') || '');
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }
      mm = path.match(/^\/api\/market\/offers\/(AC[A-Z0-9]{8})\/(photos|receipt)$/);
      if (mm && m === 'POST') {
        const len = Number(req.headers.get('Content-Length') || 0);
        if (len > 1600 * 1024) return err(req, 'Файл слишком большой', 413);
        const mime = (req.headers.get('Content-Type') || '').split(';')[0];
        const buf = await req.arrayBuffer(), sec = url.searchParams.get('s') || '';
        const r = mm[2] === 'photos' ? await addOfferPhoto(env, mm[1], sec, mime, buf) : await submitOfferReceipt(env, mm[1], sec, mime, buf);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r);
      }

      // сделки по аккаунтам (покупатель; доступ по секрету)
      if (path === '/api/market/deals' && m === 'POST') {
        const b = await req.json().catch(() => ({}));
        const r = await createDeal(env, { ip: req.headers.get('CF-Connecting-IP') || '' }, b);
        return r.error ? err(req, r.error, r.status || 400) : json(req, r, 201);
      }
      mm = path.match(/^\/api\/market\/deals\/(DL[A-Z0-9]{8})(?:\/(paid|confirm|problem))?$/);
      if (mm) {
        const sec = url.searchParams.get('s') || '';
        let r = null;
        if (m === 'GET' && !mm[2]) r = await viewDeal(env, mm[1], sec);
        else if (m === 'POST' && mm[2] === 'paid') r = await dealPaid(env, mm[1], sec);
        else if (m === 'POST' && mm[2] === 'confirm') r = await dealConfirm(env, mm[1], sec);
        else if (m === 'POST' && mm[2] === 'problem') r = await dealProblem(env, mm[1], sec);
        if (r) return r.error ? err(req, r.error, r.status || 400) : json(req, r, 200, { 'Cache-Control': 'no-store' });
      }

      // комментарии покупателей к аккаунтам
      mm = path.match(/^\/api\/accounts\/(\d{1,9})\/comments$/);
      if (mm && m === 'GET') return json(req, await listComments(env, mm[1]), 200, { 'Cache-Control': 'public, max-age=30' });
      if (mm && m === 'POST') {
        return err(req, 'Комментарии закрыты. Задайте вопрос в WhatsApp или Telegram.', 410); // одобрять их негде: веб-админки нет
      }

      // публичный список
      if (path === '/api/accounts' && m === 'GET') {
        const { results } = await env.DB.prepare(
          "SELECT * FROM accounts WHERE status != 'hidden' ORDER BY (status = 'sold'), sort DESC, id DESC"
        ).all();
        let gd = new Set(); try { await ensureMarket(env); const g = await env.DB.prepare("SELECT account_id FROM market_offers WHERE creds_enc IS NOT NULL AND creds_enc != '' AND status = 'published'").all(); gd = new Set(g.results.map(x => x.account_id)); } catch (e) { /* без флага */ }
        for (const a of results) a.gd = gd.has(a.id) ? 1 : 0;
        return json(req, { accounts: await withPhotos(env, results) }, 200, { 'Cache-Control': 'public, max-age=20' });
      }

      // Веб-админка удалена 28.12.2026 после второго взлома: управление только кнопками бота заказов и через Клода (D1)
      if (path.startsWith('/api/admin')) return err(req, 'Админка отключена', 410);

      if (path === '/' && m === 'GET') return json(req, { ok: true, service: 'diamond-kg-api' });
      return err(req, 'Not found', 404);
    } catch (e) {
      console.log('server error', String(e && e.stack || e).slice(0, 400));
      return err(req, 'Ошибка сервера. Попробуйте позже.', 500);
    }
  },
  // раз в минуту опрашиваем FazerCards по заказам, которые ещё в обработке
  async scheduled(event, env, ctx) {
    loadCosts(env); await refreshCosts(env);
    ctx.waitUntil(keepWebhooks(env).catch(() => {}));
    ctx.waitUntil(pollProcessing(env).catch(() => {}));
    ctx.waitUntil(syncAvailability(env).catch(() => {}));
    ctx.waitUntil(ensureUsersTable(env).catch(e => console.log('users: ' + e.message)));
    ctx.waitUntil(checkBalance(env).catch(() => {}));
    ctx.waitUntil(maybeSendReport(env).catch(() => {}));
    ctx.waitUntil(maybeSendWeekly(env).catch(() => {}));
    ctx.waitUntil(maybeRemindTaxes(env).catch(() => {}));
    ctx.waitUntil(remindDeals(env).catch(() => {}));
    ctx.waitUntil(cleanupFinik(env).catch(() => {}));
    ctx.waitUntil(cleanupDrafts(env).catch(() => {}));
    ctx.waitUntil(retryStuckFinikOrders(env).catch(() => {}));
    ctx.waitUntil(ipaccRemind(env).catch(() => {}));
  },
};
