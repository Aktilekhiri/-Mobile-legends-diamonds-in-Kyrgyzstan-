// «Скоро»: клиенты отмечают, что хотят игру, которой ещё нет в магазине («Хочу» + короткий комментарий).
// Один голос с устройства/IP на игру. Комментарии видны после одобрения в боте владельца. При WISH_ALERT голосах бот пишет владельцу один раз.
import { notify } from './notify.js';
import { hit, ipNet } from './blocklist.js';

export const SOON = { madout2: 'Madout 2' };
const WISH_ALERT = 10;
const clean = (v, n) => String(v == null ? '' : v).replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

let ready = false;
async function ensure(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS wishes (id INTEGER PRIMARY KEY AUTOINCREMENT, game TEXT NOT NULL, voter TEXT NOT NULL, comment TEXT NOT NULL DEFAULT \'\', status TEXT NOT NULL DEFAULT \'none\', created_at INTEGER NOT NULL, UNIQUE (game, voter))').run();
  ready = true;
}
async function voterId(ip, game) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(game + '|' + ipNet(ip)));
  return [...new Uint8Array(d)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
}

export async function wishInfo(env, game, ip, ua) {
  if (!SOON[game]) return { error: 'Игра не найдена', status: 404 };
  await ensure(env);
  const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM wishes WHERE game = ?').bind(game).first();
  const mine = await env.DB.prepare('SELECT 1 AS x FROM wishes WHERE game = ? AND voter = ?').bind(game, await voterId(ip, game)).first();
  const { results } = await env.DB.prepare("SELECT comment, created_at FROM wishes WHERE game = ? AND status = 'approved' ORDER BY created_at DESC LIMIT 20").bind(game).all();
  return { count: c.c, mine: !!mine, comments: results || [] };
}

export async function addWish(env, game, ip, ua, body) {
  if (!SOON[game]) return { error: 'Игра не найдена', status: 404 };
  await ensure(env);
  const voter = await voterId(ip, game); // без User-Agent: его меняли и слали владельцу десятки сообщений
  const comment = clean(body && body.comment, 200);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO wishes (game, voter, comment, status, created_at) VALUES (?,?,?,?,?)')
    .bind(game, voter, comment, comment ? 'pending' : 'none', Date.now()).run();
  if (!r.meta.changes) return { ok: true, already: true, ...(await wishInfo(env, game, ip, ua)) };
  const id = r.meta.last_row_id;
  const info = await wishInfo(env, game, ip, ua);
  if (comment && await hit(env, 'wishmsg', 20, 86400000)) await notify(env, `💬 «${SOON[game]}»: новый комментарий желающего\n«${comment}»\n\nПоказать на сайте?`, { inline_keyboard: [[{ text: '✅ Показать', callback_data: 'wa:' + id }, { text: '🙈 Скрыть', callback_data: 'wh:' + id }]] });
  if (info.count === WISH_ALERT) await notify(env, `🔥 «${SOON[game]}»: уже ${WISH_ALERT} желающих. Пора искать поставщика.`);
  return { ok: true, ...info, mine: true };
}

export async function setWishComment(env, id, show) {
  await ensure(env);
  const r = await env.DB.prepare("UPDATE wishes SET status = ? WHERE id = ? AND status IN ('pending','approved','hidden')").bind(show ? 'approved' : 'hidden', id).run();
  return r.meta.changes ? { ok: true } : { error: 'Комментарий не найден' };
}
