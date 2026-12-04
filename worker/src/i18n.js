// Английский для Telegram-бота, уведомлений клиенту и писем.
// Язык чата: таблица tg_lang (авто по языку Telegram, или выбран кнопкой «🌐 Language / Язык»).
// Перевод: готовый русский текст → английский по словарю i18n_en_data.js (целые фразы, затем куски фраз).
import DICT from './i18n_en_data.js';

const CYR = /[А-Яа-яЁё]/;
const L = 'А-Яа-яЁё';
const N = '(\\d(?:[\\d\\u00a0\\u202f ,]*\\d)?)';
const MON = { 'янв': 'Jan', 'фев': 'Feb', 'февр': 'Feb', 'мар': 'Mar', 'апр': 'Apr', 'мая': 'May', 'май': 'May', 'июн': 'Jun', 'июл': 'Jul', 'авг': 'Aug', 'сен': 'Sep', 'сент': 'Sep', 'окт': 'Oct', 'ноя': 'Nov', 'нояб': 'Nov', 'дек': 'Dec' };
const RULES = [
  [new RegExp('(^|\\s)от (?=\\d)', 'g'), '$1from '],
  [/(\d) до (?=\d)/g, '$1 to '],
  [new RegExp(N + '\\s?[Сс]ом(?![' + L + '])', 'g'), '$1 KGS'],
  [new RegExp('(\\d)\\s?бонус(?![' + L + '])', 'g'), '$1 bonus'],
  [new RegExp(N + ' алмаз(?:ов|а)?(?![' + L + '])', 'g'), '$1 diamonds'],
  [new RegExp(N + ' звёзд', 'g'), '$1 stars'],
  [/(\d+) месяц(?:ев|а)?/g, '$1 months'],
  [/\((\d+) мес\.?\)/g, '($1 mo)'],
  [/(\d+) мин(?![а-яё])/g, '$1 min'],
  [/(\d{1,2}) (янв|февр?|мар|апр|мая|май|июн|июл|авг|сент?|окт|нояб?|дек)\.?,?/g, (m, a, b) => a + ' ' + MON[b] + ','],
];
let FRAG = null;
function frag() {
  if (FRAG) return FRAG;
  const keys = Object.keys(DICT).filter(k => CYR.test(k)).sort((a, b) => b.length - a.length);
  // целые слова: не внутри другого русского слова
  FRAG = new RegExp('(?<![' + L + '])(?:' + keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![' + L + '])', 'g');
  return FRAG;
}
const cache = new Map();
export function toEn(s) {
  s = String(s == null ? '' : s);
  if (!CYR.test(s)) return s;
  if (cache.has(s)) return cache.get(s);
  let out = Object.prototype.hasOwnProperty.call(DICT, s.trim()) ? s.replace(s.trim(), DICT[s.trim()]) : null;
  if (out === null) {
    out = s.replace(frag(), f => DICT[f]);
    if (CYR.test(out)) for (const [re, to] of RULES) out = out.replace(re, to);
  }
  if (cache.size > 3000) cache.clear();
  cache.set(s, out);
  return out;
}
function enMarkup(m) {
  if (!m || !Array.isArray(m.inline_keyboard)) return m;
  return { ...m, inline_keyboard: m.inline_keyboard.map(row => row.map(b => ({ ...b, text: toEn(b.text), ...(b.url ? { url: String(b.url).replace('https://diamond.kg/terms/', 'https://diamond.kg/en/terms/') } : {}) }))) };
}
// Тело запроса к Bot API на английском (text / caption / кнопки)
export function enBody(body, raw) {   // raw: текст уже на языке клиента (ответ ИИ), переводим только кнопки
  const b = { ...body };
  if (b.text != null && !raw) b.text = toEn(b.text);
  if (b.caption != null && !raw) b.caption = toEn(b.caption);
  if (b.reply_markup) b.reply_markup = enMarkup(b.reply_markup);
  return b;
}

// ---------- язык чата ----------
export const autoLang = code => (!code || /^(ru|ky|kk|uz|tg|be|uk)/i.test(String(code)) ? 'ru' : 'en');
const langs = new Map();
let table = false;
async function ensure(env) {
  if (table) return;
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS tg_lang (chat INTEGER PRIMARY KEY, lang TEXT NOT NULL, manual INTEGER NOT NULL DEFAULT 0)').run();
  table = true;
}
export async function chatLang(env, chat) {
  if (chat == null || String(chat) === String(env.TELEGRAM_CHAT_ID || '')) return 'ru'; // владельцу всегда по-русски
  const k = String(chat);
  if (langs.has(k)) return langs.get(k);
  try { await ensure(env); const r = await env.DB.prepare('SELECT lang FROM tg_lang WHERE chat = ?').bind(Number(chat)).first(); const l = r && r.lang === 'en' ? 'en' : 'ru'; langs.set(k, l); return l; }
  catch (e) { return 'ru'; }
}
// при первом сообщении запоминаем язык по настройкам Telegram (ручной выбор не трогаем)
export async function noteChatLang(env, chat, code) {
  if (chat == null || langs.has(String(chat))) return;
  try {
    await ensure(env);
    const r = await env.DB.prepare('SELECT lang FROM tg_lang WHERE chat = ?').bind(Number(chat)).first();
    if (r) { langs.set(String(chat), r.lang === 'en' ? 'en' : 'ru'); return; }
    const l = autoLang(code);
    await env.DB.prepare('INSERT OR IGNORE INTO tg_lang (chat, lang, manual) VALUES (?, ?, 0)').bind(Number(chat), l).run();
    langs.set(String(chat), l);
  } catch (e) { /* не критично */ }
}
export async function setChatLang(env, chat, lang) {
  const l = lang === 'en' ? 'en' : 'ru';
  await ensure(env);
  await env.DB.prepare('INSERT INTO tg_lang (chat, lang, manual) VALUES (?, ?, 1) ON CONFLICT(chat) DO UPDATE SET lang = excluded.lang, manual = 1').bind(Number(chat), l).run();
  langs.set(String(chat), l);
  return l;
}

// язык заказа с сайта (orders.lang): письма и уведомления по заказу на этом языке
let langCol = false;
export async function ensureOrderLang(env) {
  if (langCol) return;
  try { await env.DB.prepare("ALTER TABLE orders ADD COLUMN lang TEXT NOT NULL DEFAULT 'ru'").run(); } catch (e) { /* колонка уже есть */ }
  langCol = true;
}
