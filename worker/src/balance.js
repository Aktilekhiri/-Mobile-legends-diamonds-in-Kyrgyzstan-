// Оповещение в Telegram, когда баланс FazerCards ниже порога. Проверка раз в 10 минут (из cron каждую минуту).
import { fzGetBalance } from './fazercards.js';
import { notify } from './notify.js';

export const LOW_BALANCE_USD = 116;         // порог оповещения
const REPEAT_MS = 6 * 3600 * 1000;          // пока баланс низкий, напоминаем раз в 6 часов

async function getMeta(env, k) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)').run();
  const r = await env.DB.prepare('SELECT v FROM meta WHERE k = ?').bind(k).first();
  return r ? r.v : null;
}
async function setMeta(env, k, v) {
  await env.DB.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').bind(k, String(v)).run();
}

// Сторож кошельков: сумма балансов должна сходиться с историей операций, а ручные начисления бывают только по просьбе владельца.
async function checkLedger(env) {
  const r = await env.DB.prepare("SELECT (SELECT COALESCE(SUM(balance),0) FROM wallets) - COALESCE(SUM(amount),0) AS diff, COALESCE(SUM(CASE WHEN kind IN ('admin','manual') AND amount > 0 THEN amount ELSE 0 END),0) AS hand FROM wallet_tx").first();
  const v = r.diff + '|' + r.hand, was = await getMeta(env, 'ledger_watch');
  if (v === was) return;
  await setMeta(env, 'ledger_watch', v);
  if (was === null) return;
  const [d0, h0] = was.split('|').map(Number);
  if (r.hand !== h0) await notify(env, `🚨 Баланс клиентов изменён вручную: ${r.hand - h0} сом. Если вы не просили об этом Клода, это взлом: напишите ему сразу.`);
  if (r.diff !== d0) await notify(env, `🚨 Балансы клиентов не сходятся с историей на ${r.diff - d0} сом. Напишите Клоду, чтобы проверил.`);
}

export async function checkBalance(env, now = Date.now()) {
  if (new Date(now).getUTCMinutes() % 10 !== 0) return;
  try { await checkLedger(env); } catch (e) { console.log('ledger: ' + e.message); }
  const bal = await fzGetBalance(env);
  if (bal === null) return;
  if (bal >= LOW_BALANCE_USD) {
    if ((await getMeta(env, 'low_balance_alert_at')) !== '0') await setMeta(env, 'low_balance_alert_at', 0);
    return;
  }
  const last = Number(await getMeta(env, 'low_balance_alert_at')) || 0;
  if (now - last < REPEAT_MS) return;
  await setMeta(env, 'low_balance_alert_at', now);
  await notify(env, `⚠️ Низкий баланс FazerCards: $${bal.toFixed(2)} (порог $${LOW_BALANCE_USD}).\nПополните баланс, иначе заказы не будут выдаваться автоматически.`);
}
