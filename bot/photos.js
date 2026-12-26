/* Progress photos: what the bot does with a photo, a weight and the /photo menu, and when he asks for a photo.
   The photo ids live in the person's album (album.js); the user record keeps only
     ph {mode: day | month | off, n, first, last — photos so far, ask — day of the last reminder, res — month whose
     results were sent, hi — the explanation was sent}. */
import * as L from "./lines.js";
import { dayText, kgText } from "./album.js";

const DAY_MS = 864e5;
const RESULT_HOUR = 12;
const nextDay = d => new Date(Date.parse(d) + DAY_MS).toISOString().slice(0, 10);
const MONTHS = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
/* the day of the next results: «1 января» */
export const nextResult = day => "1 " + MONTHS[Number(day.slice(5, 7)) % 12];
/* the answer to a photo: that it is saved, what to do next, when to expect the result */
export function photoAnswer(r, day, kg, today) {
  const saved = kg ? ` Вес ${kgText(kg)} кг записал.` : "", ask = "Вес, если хочешь, напиши числом, например 82,5.";
  if (r.replaced) return `Заменил фото за ${dayText(day)}: в день храню одно, последнее.${saved}`;
  if (r.n > 1) return `Есть, фото №${r.n}.${saved} До/после пришлю ${nextResult(today)}.` + (!kg && r.n <= 3 ? "\n\n" + ask : "");
  return `Есть, это твоё «до».${saved}\n\nЧто дальше:\n` + (kg ? "" : `• ${ask}\n`) +
    "• Следующие фото снимай так же: то же место, та же поза, в полный рост.\n" +
    `• ${nextResult(today)} пришлю первое до/после. Для него нужно ещё хотя бы одно фото в другой день.`;
}
const btn = (text, data) => ({ text, callback_data: "p:" + data });
export const HOME = { text: "« Главное меню", callback_data: "m:home" }, CLOSE = { text: "Закрыть", callback_data: "m:close" };

export async function album(env, id, op, body) {
  const stub = env.ALBUM.get(env.ALBUM.idFromName(String(id)));
  const r = await stub.fetch("https://album/" + op, { method: "POST", body: JSON.stringify(body || {}) });
  if (!r.ok) throw new Error("album " + op + " " + r.status);
  return r.json();
}
/* reminders are on for everyone until switched off; «Молчать» in the app silences them too, unless chosen here */
export const photoMode = u => (u.ph && u.ph.mode) || (u.on === false ? "off" : "day");
function remember(u, r) { u.ph = Object.assign(u.ph || {}, { n: r.n, first: r.first, last: r.last }); }

/* «82,5», «82.5 кг» → 82.5; anything else → null */
export function parseKg(text, whole) {
  const m = (whole ? /^\s*(?:вес\s*)?(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:кг|kg)?\.?\s*$/i : /(?:^|\s)(\d{2,3}(?:[.,]\d{1,2})?)(?:\s*(?:кг|kg))?(?=$|[\s.,;!])/i).exec(text || "");
  const kg = m && Number(m[1].replace(",", "."));
  return kg >= 30 && kg <= 250 ? kg : null;
}
/* enough for a clip 960 px high, not the largest one */
function pickSize(sizes) {
  const s = sizes.slice().sort((a, b) => a.height * a.width - b.height * b.width);
  return s.find(x => Math.max(x.width, x.height) >= 1100) || s[s.length - 1];
}

/* returns true when the message was about photos */
export async function onPhotoMessage(msg, u, env, today, localDay, say) {
  const text = (msg.text || "").trim();
  if (msg.photo && msg.photo.length) {
    /* the day it was sent; a forwarded photo keeps its own day, so old ones can be added */
    const sent = (msg.forward_origin && msg.forward_origin.date) || msg.date;
    const day = sent ? localDay(u, sent * 1000) : today, p = pickSize(msg.photo), kg = parseKg(msg.caption);
    let r;
    try { r = await album(env, u.id, "add", { day, fid: p.file_id, w: p.width, h: p.height, kg, grp: msg.media_group_id }); }
    catch (e) { console.log("photo not saved", u.id, e); await say("Не смог сохранить фото. Пришли ещё раз чуть позже."); return true; }
    remember(u, r);
    if (r.skip) return true;
    await say(photoAnswer(r, day, kg, today), { inline_keyboard: [[btn("Меню фото", "menu"), btn("Удалить фото", "del:" + day)]] });
    return true;
  }
  if (msg.document && /^image\//.test(msg.document.mime_type || "")) { await say("Пришли как фото, а не файлом, тогда сохраню."); return true; }
  if (/^\/photo\b/.test(text)) { const m = await menu(u, env); await say(m.text, m.kb); return true; }
  const kg = parseKg(text, true);
  if (kg) {
    const fresh = u.ph && u.ph.last && nextDay(u.ph.last) >= today;   /* today's photo or yesterday's late one */
    if (fresh && (await album(env, u.id, "weigh", { day: u.ph.last, kg })).ok) await say(`Записал ${kgText(kg)} кг к фото за ${dayText(u.ph.last)}.`);
    else await say("Сначала фото, потом вес.");
    return true;
  }
  return false;
}

/* ---------- the screens: one message that changes. {text | photo + caption, kb}; toast — a short pop-up instead ---------- */
const back = [btn("« Назад", "menu"), CLOSE];
async function menu(u, env, note) {
  const r = await album(env, u.id, "stats");
  remember(u, r);
  const has = r.n ? `Сохранено: ${r.n}, первое ${dayText(r.first)}.` : L.PHOTO_HOW + "\n\nТвоих фото пока нет, жду первое.";
  return {
    text: (note ? note + "\n\n" : "") + (r.n ? "📸 Фото прогресса\n\n" : "") + `${has}\n\nНовое фото просто отправь в этот чат. Кнопки нажимать не обязательно.`,
    kb: { inline_keyboard: [...(r.n ? [[btn("Мои фото", "see-last")]] : []), ...(r.n > 1 ? [[btn("Собрать до/после и видео", "now")]] : []),
      [...(r.n ? [btn("Как сниматься", "how")] : []), btn("Напоминания", "freq")], [HOME, CLOSE]] }
  };
}
function freq(u) {
  const mode = photoMode(u), pick = (k, t) => [btn((mode === k ? "✓ " : "") + t, "mode-" + k)];
  return { text: "Как часто напоминать о фото?", kb: { inline_keyboard: [pick("day", "Каждый день"), pick("month", "Раз в месяц"), pick("off", "Не напоминать"), back] } };
}
/* one photo with arrows; Telegram shows it by its id, nothing is downloaded here */
async function look(u, env, to, day) {
  const r = await album(env, u.id, "look", { to, day });
  if (!r.photo) return menu(u, env);
  const p = r.photo, go = (t, k) => btn(t, `see-${k}:${p.day}`);
  const arrows = [...(r.i > 1 ? [go("⏮", "first"), go("◀️", "prev")] : []), ...(r.i < r.n ? [go("▶️", "next"), go("⏭", "last")] : [])];
  return { photo: p.fid, caption: `${dayText(p.day)}${p.kg ? ` · ${kgText(p.kg)} кг` : ""}\nФото ${r.i} из ${r.n}`,
    kb: { inline_keyboard: [...(arrows.length ? [arrows] : []), [btn("Удалить это фото", "ask:" + p.day)], back] } };
}
/* the buttons; null for unknown data */
export async function onPhotoButton(data, u, env) {
  const m = /^p:(menu|how|freq|now|see-last|mode-(day|month|off)|(see-(first|prev|next|last|at)|ask|drop|del):(\d{4}-\d{2}-\d{2}))$/.exec(data);
  if (!m) return null;
  const [, all, mode, act, to, day] = m;
  if (all === "menu") return menu(u, env);
  if (all === "how") return { text: L.PHOTO_HOW, kb: { inline_keyboard: [back] } };
  if (all === "freq") return freq(u);
  if (all === "see-last") return look(u, env, "last", "");
  if (all === "now") {
    const r = await album(env, u.id, "now", { chat: u.id });
    return menu(u, env, r.busy ? "Уже собираю, подожди немного." : r.few ? "Нужно хотя бы два фото за разные дни." : "Собираю, скоро пришлю.");
  }
  if (mode) { u.ph = Object.assign(u.ph || {}, { mode }); return freq(u); }
  if (to) return look(u, env, to, day);
  if (act === "ask") return { caption: `Удалить фото за ${dayText(day)}? Вернуть его в альбом можно будет, только прислав заново.`, kb: { inline_keyboard: [[btn("Да, удалить", "drop:" + day), btn("Нет", "see-at:" + day)]] } };
  remember(u, await album(env, u.id, "remove", { day }));
  if (act === "drop") return look(u, env, "at", day);   /* the nearest one takes its place */
  return { text: `Удалил фото за ${dayText(day)} из альбома. Из чата удали сам, если нужно.`, kb: { inline_keyboard: [[btn("Меню фото", "menu"), CLOSE]] } };
}

/* what to ask today, or null. The last day of a month is for everyone: the results are made the next noon. */
export function photoAsk(u, day) {
  const mode = photoMode(u), ph = u.ph || {};
  if (mode === "off" || ph.last === day || ph.ask === day || (u.quiet && day < u.quiet)) return null;
  const monthly = nextDay(day).slice(8) === "01";
  if (mode === "month" && !monthly) return null;
  return { kind: monthly && ph.n ? "phm" : "phd", lines: monthly && ph.n ? L.PHOTO_MONTH : L.PHOTO_DAY, intro: ph.hi || ph.n ? "" : L.PHOTO_HOW };
}
/* under every photo reminder: everything else is inside the menu */
export const askRows = u => [[btn("Меню фото", "menu"), photoMode(u) === "off" ? btn("Напоминать", "freq") : btn("Не напоминать", "mode-off")]];

/* the first of a month (or the next two days, if the bot was down): start building the results. True when the record changed. */
export async function photoResults(u, day, hour, env) {
  const ph = u.ph, month = day.slice(0, 7);
  if (!ph || !ph.n || ph.res === month || day.slice(8) > "03" || hour < RESULT_HOUR || hour > 21) return false;
  if (ph.first >= month + "-01") return false;
  await album(env, u.id, "month", { chat: u.id, day, note: photoMode(u) === "off" ? "" : L.PHOTO_NEW_MONTH });
  ph.res = month;
  return true;
}
