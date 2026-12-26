/* Шлёпа — Telegram bot for the gym log mini app, running on Cloudflare Workers.
   - POST /tg      : Telegram webhook (checked with a secret header derived from the bot token)
   - POST /sync    : the mini app sends the settings and what is next in turn; gets the visits marked in the chat
   - POST /workout : the mini app sends today's result (both checked with the Telegram initData signature)
   - cron 15 min   : the only messages he starts himself —
       * mode "rare" (default): no workout for 3, 7, 14, 30 days — one message per step, then silence
         until the next workout;
       * mode "days": on the program's days, if there was no workout yet that day;
       * Sunday evening: the week in a few lines, only when there was at least one workout.
       * progress photos (photos.js): a reminder every day or once a month, joined to the message above if there
         is one that day; on the first of a month the pictures and clips built by the album (album.js).
     Every message has answers: been already / tomorrow / leave me alone for a week. An answer edits the
     message instead of adding a new one.
   Phrases live in lines.js. Secrets: BOT_TOKEN. Storage: KV namespace bound as KV, one record per user:
     id, name, on, mode, hour, tz, days {weekday: workout}, next {w, then, ex, was, up}, lastW — last visit,
     wr {date: {n, up, ci}} — the last two weeks, visits [date] — marked in the chat, not yet in the app,
     step — the "away" step already sent, extra — "tomorrow", quiet — silent until that date,
     last — day of the last message, dig — week already summed up, seen — phrases used lately, ph — photos,
     news — the last message to everyone he got. */

import * as L from "./lines.js";
import { onPhotoMessage, onPhotoButton, photoAsk, photoResults, askRows, HOME, CLOSE } from "./photos.js";

const APP_URL = "https://ineedaglokk.github.io/gym-log/";
const APP_ORIGIN = "https://ineedaglokk.github.io";
const DAY_MS = 864e5;
const STEPS = [3, 7, 14, 30];
const DIGEST_HOUR = 19;

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
    if (url.pathname === "/tg" && req.method === "POST") {
      if (req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== (await hookSecret(env))) return new Response("forbidden", { status: 403 });
      const update = await req.json().catch(() => null);
      if (update) ctx.waitUntil(onUpdate(update, env).catch(e => console.log("update failed", e)));
      return new Response("ok");
    }
    if (url.pathname === "/sync" && req.method === "POST") return cors(await onSync(req, env));
    if (url.pathname === "/workout" && req.method === "POST") return cors(await onWorkout(req, env));
    return new Response("Шлёпа на месте 💪");
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(tick(env, Date.now())); }
};

/* ---------- Telegram helpers ---------- */
async function tg(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body)
  });
  return r.json().catch(() => ({ ok: false }));
}
const appBtn = (text, hash) => ({ text, web_app: { url: APP_URL + (hash || "") } });
const kb = (...rows) => ({ inline_keyboard: rows });
const cb = (text, k, day) => ({ text, callback_data: "n:" + k + ":" + day });
const nudgeKb = day => kb([appBtn("Открыть табличку")], [cb("Уже был", "was", day), cb("Завтра", "tmrw", day)], [cb("Не трогай неделю", "week", day)]);
const openKb = () => kb([appBtn("Открыть табличку")]);
const homeKb = () => kb([appBtn("Открыть табличку")], [{ text: "Фото прогресса", callback_data: "p:menu" }], [{ text: "Итог недели", callback_data: "m:week" }], [CLOSE]);

async function hex(buf) { return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join(""); }
async function hookSecret(env) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("shlepa-hook:" + env.BOT_TOKEN));
  return (await hex(d)).slice(0, 48);
}

/* ---------- visits ---------- */
const dayStr = ms => new Date(ms).toISOString().slice(0, 10);
const localDay = (u, ms) => dayStr(ms - (u.tz || 0) * 60000);   /* tz is getTimezoneOffset(): minutes behind UTC */
const addDays = (d, n) => dayStr(Date.parse(d) + n * DAY_MS);
const dayGap = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
const weekday = d => (new Date(d).getUTCDay() + 6) % 7;
const weekOf = d => addDays(d, -weekday(d));
/* the training results by day; days older than two weeks are dropped */
function putDay(u, date, val) {
  u.wr = u.wr || {};
  if (val) u.wr[date] = val; else delete u.wr[date];
  for (const d of Object.keys(u.wr)) if (dayGap(d, date) > 14) delete u.wr[d];
  const days = Object.keys(u.wr).sort(), last = days[days.length - 1];
  if (last && (!u.lastW || last > u.lastW || (!val && u.lastW === date))) u.lastW = last;
  else if (!last && u.lastW === date) delete u.lastW;
  if (val) { delete u.step; delete u.extra; delete u.quiet; }   /* he is back: the count starts over */
}
const weekVisits = (u, day) => Object.keys(u.wr || {}).filter(d => weekOf(d) === weekOf(day)).sort();
function markVisit(u, date) {
  if (u.wr && u.wr[date]) return false;
  putDay(u, date, { n: 0, ci: 1 });
  if (u.next && u.next.then) u.next = { w: u.next.then };   /* until the app sends a fresh one */
  u.visits = [...new Set((u.visits || []).concat(date))].slice(-14);
  return true;
}
function visitText(u, date, fresh) {
  const n = weekVisits(u, date).length;
  return (fresh ? "Засчитал. " : "Уже засчитано. ") + (n > 1 ? `Это ${n}-я на неделе.` : "Первая на неделе.") + " Подходы можно вписать позже.";
}

/* ---------- messages from users ---------- */
const HOME_TEXT = "Главное меню. Можно ничего не нажимать: фото просто отправь в чат, а про тренировку напиши «был».";
const HELP = "О тренировках пишу редко: если тебя долго нет в зале, и по воскресеньям с итогом недели. О фото напоминаю каждый день, поменять можно в /photo.\n\n" +
  "Можешь написать мне:\n«был» — засчитаю тренировку без записи\nфото — соберу до/после и видео, как ты меняешься\n/photo — твои фото, как снимать и что к чему\n/menu — главное меню\n/week — что за неделю\n/fun — прикол\n\n" +
  "Как часто писать о тренировках — в приложении, вкладка «Программа».";
async function onUpdate(update, env) {
  if (update.callback_query) return onAnswer(update.callback_query, env);
  const msg = update.message;
  if (!msg || !msg.chat || msg.chat.type !== "private" || !msg.from) return;
  const text = (msg.text || "").trim(), low = text.toLowerCase();
  const known = await getUser(env, msg.from.id);
  if (!known.id) known.news = L.NEWS.id;   /* a newcomer gets the explanation with the first reminder */
  const u = Object.assign(known, { id: msg.from.id, started: true, blocked: false });
  if (msg.from.first_name) u.name = msg.from.first_name;
  const say = (t, markup) => tg(env, "sendMessage", { chat_id: msg.chat.id, text: t, reply_markup: markup || kb([appBtn("Открыть табличку")], [{ text: "Меню", callback_data: "m:home" }]) });
  const today = localDay(u, Date.now());
  if (await onPhotoMessage(msg, u, env, today, localDay, say)) { /* answered there */ }
  else if (low.startsWith("/start")) {
    await say(`Привет${u.name ? ", " + u.name : ""}! Я Шлёпа 😼\n\n` +
      "Веду твою табличку тренировок: вписываешь вес и повторы, я помню, что было в прошлый раз и что дальше по очереди.\n\n" + HELP, homeKb());
  } else if (/^\/menu\b/.test(low) || low === "меню") {
    await say(HOME_TEXT, homeKb());
  } else if (/^\/week\b/.test(low)) {
    await say(weekText(u, today));
  } else if (/^\/fun\b/.test(low) || /прикол|шутк|скучн|анекдот/.test(low)) {
    await say(pickFor(u, "fun", L.FUN).replace("{n}", u.name ? u.name + ", " : ""));
  } else if (/(^|\s)(был|была|сходил|сходила|потренил|позанимал(ся|ась)|тренировал(ся|ась))([\s.,!)]|$)/.test(low) && !/(^|\s)не(\s|$)/.test(low)) {
    const d = /вчера/.test(low) ? addDays(today, -1) : today;
    await say(visitText(u, d, markVisit(u, d)), kb([appBtn("Вписать подходы")], ...((u.visits || []).includes(d) ? [[cb("Отменить", "undo", d)]] : [])));
  } else await say(HELP);
  await putUser(env, u);
}

/* ---------- answers to the buttons ---------- */
/* buttons of the messages sent before this version keep working */
const OLD = { go: "open", better: "open", sick: "week", still: "week", work: "tmrw", tired: "tmrw", tmrw: "tmrw" };
/* the menus: one message that changes from screen to screen */
const weekText = (u, day) => digest(u, day) || "На этой неделе пока пусто." + nextLine(u, "\n\nДальше по очереди");
async function onMenu(q, env, id) {
  const known = await getUser(env, id), before = JSON.stringify(known);
  const u = Object.assign(known, { id, started: true, blocked: false }), k = q.data;
  let a = null, toast = "Не получилось, попробуй ещё раз.";
  try {
    if (k === "m:close") { await dismiss(q, env); toast = ""; }
    else {
      a = k === "m:home" ? { text: HOME_TEXT, kb: homeKb() } : k === "m:week" ? { text: weekText(u, localDay(u, Date.now())), kb: kb([HOME, CLOSE]) } : await onPhotoButton(k, u, env);
      if (!a || !q.message || (await show(q, a, env))) toast = "";
      else if (a.photo) toast = "Telegram не показал это фото.";
    }
  } catch (e) { console.log("menu failed", k, e); }
  await tg(env, "answerCallbackQuery", { callback_query_id: q.id, ...(toast ? { text: toast } : {}) });
  if (JSON.stringify(u) !== before) await putUser(env, u);
}
/* a text can become a photo, but not the other way round: then a new message replaces the old one */
async function show(q, a, env) {
  const chat_id = q.message.chat.id, message_id = q.message.message_id, reply_markup = a.kb, was = !!(q.message.photo && q.message.photo.length);
  let r;
  if (a.photo) r = await tg(env, "editMessageMedia", { chat_id, message_id, media: { type: "photo", media: a.photo, caption: a.caption }, reply_markup });
  else if (a.caption) r = await tg(env, "editMessageCaption", { chat_id, message_id, caption: a.caption, reply_markup });
  else if (!was) r = await tg(env, "editMessageText", { chat_id, message_id, text: a.text, reply_markup });
  else { r = await tg(env, "sendMessage", { chat_id, text: a.text, reply_markup }); if (r.ok) await dismiss(q, env); }
  return r.ok || /not modified/.test(r.description || "");
}
/* removes a menu; one older than two days cannot be deleted, so it only loses the buttons */
async function dismiss(q, env) {
  if (!q.message) return;
  const at = { chat_id: q.message.chat.id, message_id: q.message.message_id };
  if (!(await tg(env, "deleteMessage", at)).ok) await tg(env, "editMessageReplyMarkup", at);
}
async function onAnswer(q, env) {
  if (q.from && /^[pm]:/.test(q.data || "")) return onMenu(q, env, q.from.id);
  const m = /^(a|n):([a-z]+):(\d{4}-\d{2}-\d{2})$/.exec(q.data || ""), id = q.from && q.from.id;
  await tg(env, "answerCallbackQuery", { callback_query_id: q.id });
  if (!m || !id) return;
  const k = m[1] === "a" ? OLD[m[2]] : m[2], d = m[3];
  const u = Object.assign(await getUser(env, id), { id, started: true, blocked: false });
  if (!u.name) u.name = q.from.first_name || "";
  const today = localDay(u, Date.now());
  let text, markup = openKb();
  if (k === "was") {
    text = visitText(u, d, markVisit(u, d));
    markup = kb([appBtn("Вписать подходы")], ...((u.visits || []).includes(d) ? [[cb("Отменить", "undo", d)]] : []));
  } else if (k === "undo") {
    if ((u.visits || []).includes(d)) {
      u.visits = u.visits.filter(x => x !== d);
      if (u.wr && u.wr[d] && u.wr[d].ci) putDay(u, d, null);
      text = "Отменил.";
    } else text = "Она уже в журнале — отменить можно в приложении.";
  } else if (k === "tmrw") { u.extra = addDays(today, 1); text = "Ок, напомню завтра."; }
  else if (k === "week") { u.quiet = addDays(today, 7); delete u.extra; text = "Ок, неделю молчу."; }
  else if (k === "open") text = "Погнали.";
  else return;
  if (q.message) await tg(env, "editMessageText", { chat_id: q.message.chat.id, message_id: q.message.message_id, text, reply_markup: markup });
  await putUser(env, u);
}

/* ---------- the mini app ---------- */
const str = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
const int = (v, lo, hi, def) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def; };
const isDay = d => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
const cleanNext = x => x && typeof x === "object" && x.w ? { w: str(x.w, 30), then: str(x.then, 30), ex: str(x.ex, 60), was: str(x.was, 24), up: str(x.up, 16) } : null;
async function signedBody(req, env) {
  const body = await req.json().catch(() => null);
  if (!body || typeof body.initData !== "string") return { err: json({ ok: false, error: "bad request" }, 400) };
  const user = await checkInitData(body.initData, env.BOT_TOKEN);
  return user ? { body, user } : { err: json({ ok: false, error: "bad signature" }, 403) };
}
async function onSync(req, env) {
  const { body, user, err } = await signedBody(req, env);
  if (err) return err;
  const u = await getUser(env, user.id), before = JSON.stringify(u);
  if (!u.id) u.news = L.NEWS.id;
  const days = {};
  if (body.days && typeof body.days === "object") {
    for (const [k, v] of Object.entries(body.days)) {
      const d = Number(k);
      if (Number.isInteger(d) && d >= 0 && d < 7) days[d] = String(v || "Тренировка").slice(0, 30);
    }
  }
  Object.assign(u, { id: user.id, on: !!body.on, hour: int(body.hour, 0, 23, 18), tz: int(body.tz, -840, 840, 0), days, name: user.first_name || u.name || "" });
  if (body.mode === "rare" || body.mode === "days") u.mode = body.mode;   /* app versions before v2 do not send it */
  if (body.next !== undefined) u.next = cleanNext(body.next);
  if (body.wa) u.blocked = false;   /* the user has just allowed the bot to write */
  if (Array.isArray(body.got)) u.visits = (u.visits || []).filter(d => !body.got.includes(d));
  if (JSON.stringify(u) !== before) await putUser(env, u);   /* KV writes are few on the free plan */
  return json({ ok: true, started: !!(u.started || user.allows_write_to_pm || body.wa), visits: u.visits || [] });
}
/* only the comparison comes here: exercise name, today's best, the previous best */
async function onWorkout(req, env) {
  const { body, user, err } = await signedBody(req, env);
  if (err) return err;
  const date = isDay(body.date) ? body.date : null;
  if (!date) return json({ ok: false, error: "bad date" }, 400);
  const u = await getUser(env, user.id), before = JSON.stringify(u);
  if (u.on === false) return json({ ok: true, skipped: true });
  u.id = user.id; u.tz = int(body.tz, -840, 840, u.tz || 0);
  if (!u.name) u.name = user.first_name || "";
  if (body.next !== undefined) u.next = cleanNext(body.next);
  const n = int(body.n, 0, 99, 0);
  if (n) {
    const up = (Array.isArray(body.up) ? body.up : []).filter(x => x && x.n && x.now).slice(0, 12)
      .map(x => ({ n: str(x.n, 60), now: str(x.now, 48), r: !!x.r })).sort((a, b) => b.r - a.r).slice(0, 4);
    putDay(u, date, { n, up });
  } else if (body.ci) { if (!u.wr || !u.wr[date] || !u.wr[date].ci) putDay(u, date, { n: 0, ci: 1 }); }
  else if (!(u.visits || []).includes(date)) putDay(u, date, null);   /* the record for today was deleted */
  if (JSON.stringify(u) !== before) await putUser(env, u);
  return json({ ok: true });
}

/* https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app */
async function checkInitData(initData, token) {
  const p = new URLSearchParams(initData);
  const hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const check = [...p.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => `${k}=${v}`).join("\n");
  const enc = new TextEncoder();
  const k1 = await crypto.subtle.importKey("raw", enc.encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const secret = await crypto.subtle.sign("HMAC", k1, enc.encode(token));
  const k2 = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const calc = await hex(await crypto.subtle.sign("HMAC", k2, enc.encode(check)));
  if (calc !== hash) return null;
  const authDate = Number(p.get("auth_date") || 0) * 1000;
  if (!authDate || Date.now() - authDate > 7 * DAY_MS) return null;
  try { return JSON.parse(p.get("user") || "null"); } catch (e) { return null; }
}

/* ---------- storage ---------- */
async function getUser(env, id) { return (await env.KV.get("user:" + id, "json")) || {}; }
/* what only the versions before v2 used */
const GONE = ["fun", "funAt", "mood", "sick", "rep", "repSent", "brag"];
async function putUser(env, u) {
  if (!u.lastW && u.repSent) u.lastW = u.repSent;
  for (const k of GONE) delete u[k];
  if (typeof u.extra === "object") delete u.extra;
  await env.KV.put("user:" + u.id, JSON.stringify(u));
}

/* ---------- texts ---------- */
const plural = (n, a, b, c) => { const x = n % 10, y = n % 100; return x === 1 && y !== 11 ? a : x >= 2 && x <= 4 && (y < 10 || y >= 20) ? b : c; };
const daysWord = n => n + " " + plural(n, "день", "дня", "дней");
/* a random phrase that was not used recently for this user (the last few are remembered per kind) */
function pickFor(u, kind, arr) {
  u.seen = u.seen || {};
  const recent = (u.seen[kind] || []).filter(i => i < arr.length);
  const keep = Math.min(arr.length - 1, 10);
  let pool = arr.map((_, i) => i).filter(i => recent.indexOf(i) < 0);
  if (!pool.length) pool = arr.map((_, i) => i);
  const i = pool[Math.floor(Math.random() * pool.length)];
  u.seen[kind] = [i].concat(recent).slice(0, keep);
  return arr[i];
}
/* long names cut at a word, without a dangling preposition */
function shortName(t) {
  t = String(t).replace(/\s*\([^)]*\)/g, "").trim();
  if (t.length <= 34) return t;
  const w = t.slice(0, 35).split(" ").slice(0, -1);
  while (w.length > 2 && /^(с|со|на|в|во|к|у|за|по|от|до|из|для|и)$/i.test(w[w.length - 1])) w.pop();
  return w.join(" ") + "…";
}
const compact = t => String(t).replace(/ кг × /g, "×");
function beatLine(u) {
  const x = u.next;
  if (!x || !x.ex) return "";
  return "\n" + shortName(x.ex) + (x.was ? ": было " + x.was : "") + (x.up ? ", пора " + x.up : "");
}
const nextLine = (u, lead) => (u.next ? `${lead} «${u.next.w}».` + beatLine(u) : "");
function nudge(u, kind, arr, w, vars) {
  let t = pickFor(u, kind, arr).split("{w}").join(w);
  for (const [k, v] of Object.entries(vars || {})) t = t.split("{" + k + "}").join(v);
  /* «что побить» only when the message is about the same workout */
  return t.charAt(0).toUpperCase() + t.slice(1) + (u.next && u.next.w === w ? beatLine(u) : "");
}
/* the week in a few lines: how many, up to three things that grew (records first), what is next */
function digest(u, day) {
  const ds = weekVisits(u, day);
  if (!ds.length) return "";
  const best = new Map();   /* the last result of the week for each exercise */
  ds.forEach(d => (u.wr[d].up || []).forEach(x => { const o = best.get(x.n); best.set(x.n, { n: x.n, now: x.now, r: x.r || !!(o && o.r) }); }));
  const up = [...best.values()].sort((a, b) => b.r - a.r);
  const out = [`Неделя: ${ds.length} ${plural(ds.length, "тренировка", "тренировки", "тренировок")}.`];
  if (up.length) out.push("Прибавил:\n" + up.slice(0, 3).map(x => (x.r ? "🏆 " : "• ") + shortName(x.n) + " — " + compact(x.now)).join("\n"));
  if (u.next) out.push(`Дальше по очереди «${u.next.w}».`);
  return out.join("\n\n");
}

/* ---------- every 15 minutes ---------- */
export async function tick(env, now) {
  let cursor;
  do {
    const page = await env.KV.list({ prefix: "user:", cursor });
    for (const k of page.keys) {
      try {
        const u = await env.KV.get(k.name, "json");
        if (u && (await serveUser(env, u, now))) await putUser(env, u);
      } catch (e) { console.log("user failed", k.name, e); }   /* one bad record must not silence the rest */
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);
}
/* what to say to this user right now, or null */
export function plan(u, now) {
  const day = localDay(u, now), hour = new Date(now - (u.tz || 0) * 60000).getUTCHours();
  if (u.last === day) return null;   /* never two messages a day */
  if (weekday(day) === 6 && hour >= DIGEST_HOUR && hour < 22 && u.dig !== weekOf(day)) {
    const text = digest(u, day);
    if (text) return { text, kb: kb([appBtn("Мой прогресс", "#year")]), patch: { dig: weekOf(day) } };
  }
  if (hour !== (u.hour == null ? 18 : u.hour) || (u.quiet && day < u.quiet)) return null;
  const last = u.lastW || u.repSent || null;
  if (last === day || (u.visits || []).includes(day)) return null;
  const planned = u.days && u.days[weekday(day)];
  const w = (u.next && u.next.w) || planned || "Тренировка";
  if (u.extra && u.extra === day) return { text: nudge(u, "tm", L.TOMORROW, w), kb: nudgeKb(day), patch: { extra: undefined } };
  if (u.mode === "days") return planned ? { text: nudge(u, "pl", L.PLAN, w), kb: nudgeKb(day), patch: {} } : null;
  if (!last) return null;   /* has not started yet — nothing to remind of */
  const gap = dayGap(last, day), step = STEPS.filter(s => gap >= s).pop();
  if (!step || step <= (u.step || 0) || gap > 60) return null;
  return { text: nudge(u, "aw" + step, L.AWAY[step], w, { g: daysWord(gap) }), kb: nudgeKb(day), patch: { step } };
}
/* the message of this moment: about training, about a photo, or both in one */
export function compose(u, now) {
  const day = localDay(u, now), hour = new Date(now - (u.tz || 0) * 60000).getUTCHours();
  const p = u.on ? plan(u, now) : null;
  const ask = u.last === day ? null : photoAsk(u, day);
  if (!ask || (!p && hour !== (u.hour == null ? 18 : u.hour))) return p;
  /* the Sunday summary comes later today: the photo goes with it */
  if (!p && u.on && weekday(day) === 6 && hour < DIGEST_HOUR && u.dig !== weekOf(day) && digest(u, day)) return null;
  const text = (ask.intro ? ask.intro + "\n\n" : "") + pickFor(u, ask.kind, ask.lines) + "\n\n" + L.PHOTO_SEND;
  const patch = { ph: Object.assign({}, u.ph, { ask: day, hi: 1 }) };
  return p ? { text: p.text + "\n\n" + text, kb: kb(...p.kb.inline_keyboard, ...askRows(u)), patch: { ...p.patch, ...patch } } : { text, kb: kb(...askRows(u)), patch };
}
/* the owner's message to everyone, once per person, by day; it takes the place of today's reminder.
   Goes to those who chose «Молчать» too: it is one message, not a reminder. True when the record changed. */
async function tellNews(env, u, now) {
  const hour = new Date(now - (u.tz || 0) * 60000).getUTCHours(), day = localDay(u, now);
  if (u.news === L.NEWS.id || hour < 9 || hour > 21) return false;
  const r = await tg(env, "sendMessage", { chat_id: u.id, text: L.NEWS.text, reply_markup: kb(...askRows(u)) });
  if (!r.ok && (!r.error_code || r.error_code === 429 || r.error_code >= 500)) return false;   /* try again in 15 minutes */
  if (r.error_code === 403) u.blocked = true;
  Object.assign(u, { news: L.NEWS.id, last: day, ph: Object.assign({}, u.ph, { ask: day, hi: 1 }) });
  return true;
}
/* returns true when the user record changed */
async function serveUser(env, u, now) {
  if (u.blocked || !u.id) return false;
  if (await tellNews(env, u, now)) return true;
  let changed = false;
  try { changed = await photoResults(u, localDay(u, now), new Date(now - (u.tz || 0) * 60000).getUTCHours(), env); }
  catch (e) { console.log("photo results failed", u.id, e); }   /* tried again in 15 minutes; the reminders go on */
  const p = compose(u, now);
  if (!p) return changed;
  const r = await tg(env, "sendMessage", { chat_id: u.id, text: p.text, reply_markup: p.kb });
  if (!r.ok && r.error_code !== 403) return changed;   /* Telegram hiccup: try again in 15 minutes */
  if (!r.ok) u.blocked = true;   /* the user blocked the bot or never started it */
  Object.assign(u, p.patch, { last: localDay(u, now) });
  return true;
}

/* ---------- http helpers ---------- */
function json(obj, status) { return new Response(JSON.stringify(obj), { status: status || 200, headers: { "content-type": "application/json" } }); }
function cors(res) {
  const h = new Headers(res.headers);
  h.set("Access-Control-Allow-Origin", APP_ORIGIN);
  h.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  h.set("Access-Control-Allow-Headers", "content-type");
  return new Response(res.body, { status: res.status, headers: h });
}
