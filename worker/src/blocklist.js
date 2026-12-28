// Блокировка IP (инцидент 28.12.2026: сканер слал SQL-инъекции и фейковые объявления/отзывы).
// Пустой список = никого не блокируем. Добавление — только через blockIp() по явной просьбе.
// Один клиент IPv6 владеет целой сетью /64: для лимитов считаем её одним адресом
export function ipNet(ip) {
  ip = String(ip || 'x');
  if (!ip.includes(':')) return ip;
  const [a, b = ''] = ip.toLowerCase().split('::'), l = a.split(':').filter(Boolean), r = b.split(':').filter(Boolean);
  const full = ip.includes('::') ? [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill('0'), ...r] : l;
  return full.slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':') + '::/64';
}

// Общий атомарный лимит (таблица promo_tries): true = можно, false = предел исчерпан
export async function hit(env, who, max, ms) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS promo_tries (who TEXT NOT NULL, at INTEGER NOT NULL)').run();
  const t = Date.now();
  const r = await env.DB.prepare('INSERT INTO promo_tries (who, at) SELECT ?1, ?2 WHERE (SELECT COUNT(*) FROM promo_tries WHERE who = ?1 AND at > ?3) < ?4').bind(who, t, t - ms, max).run();
  return !!r.meta.changes;
}
let ready = false;
async function ensure(env) {
  if (ready) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS blocked_ips (ip TEXT PRIMARY KEY, reason TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL)').run();
  ready = true;
}

export async function isBlockedIp(env, ip) {
  if (!ip) return false;
  await ensure(env);
  const r = await env.DB.prepare('SELECT 1 AS x FROM blocked_ips WHERE ip IN (?, ?)').bind(ip, ipNet(ip)).first();
  return !!r;
}

export async function blockIp(env, ip, reason) {
  await ensure(env);
  await env.DB.prepare("INSERT INTO blocked_ips (ip, reason, created_at) VALUES (?,?,?) ON CONFLICT(ip) DO UPDATE SET reason = excluded.reason")
    .bind(ipNet(ip), reason || '', Date.now()).run();
}
