import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import worker, { plan, tick } from "../bot/worker.js";
import { NEWS } from "../bot/lines.js";

const TOKEN = "1:test";
const at = (d, h) => Date.parse(d + "T" + String(h).padStart(2, "0") + ":05:00Z");
const base = o => Object.assign({ id: 7, on: true, hour: 18, tz: 0, ph: { mode: "off" }, news: NEWS.id, next: { w: "Низ", ex: "Присед", was: "80×8", up: "85 кг" } }, o);
function world(user) {
  const kv = new Map(user ? [["user:7", JSON.stringify(user)]] : []), sent = [];
  let puts = 0;
  const env = { BOT_TOKEN: TOKEN, KV: {
    get: async k => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => { puts++; kv.set(k, v); },
    list: async () => ({ keys: [...kv.keys()].map(name => ({ name })), list_complete: true }) } };
  globalThis.fetch = async (url, o) => { sent.push({ method: url.split("/").pop(), body: JSON.parse(o.body) }); return { json: async () => ({ ok: true }) }; };
  return { env, sent, user: () => JSON.parse(kv.get("user:7")), puts: () => puts };
}
function initData() {
  const p = { auth_date: String(Math.floor(Date.now() / 1000)), user: JSON.stringify({ id: 7, first_name: "Т" }) };
  const check = Object.entries(p).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => k + "=" + v).join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(TOKEN).digest();
  return new URLSearchParams({ ...p, hash: crypto.createHmac("sha256", secret).update(check).digest("hex") }).toString();
}
const post = (env, path, body, headers) => worker.fetch(new Request("https://x" + path, { method: "POST", headers, body: JSON.stringify(body) }), env, { waitUntil: p => { env.wait = p; } });
const secret = crypto.createHash("sha256").update("shlepa-hook:" + TOKEN).digest("hex").slice(0, 48);
async function hook(env, update) { await post(env, "/tg", update, { "X-Telegram-Bot-Api-Secret-Token": secret }); await env.wait; }
const press = data => ({ callback_query: { id: "1", from: { id: 7 }, data, message: { message_id: 5, chat: { id: 7 } } } });
const todayIso = new Date().toISOString().slice(0, 10);

test("rare: one message at 3, 7, 14, 30 days, then silence", async () => {
  const w = world(base({ lastW: "2026-11-02" }));   /* Monday; Sundays have no digest without visits */
  const days = [];
  for (let i = 0; i < 90; i++) {
    const d = new Date(Date.parse("2026-11-02") + i * 864e5).toISOString().slice(0, 10), n = w.sent.length;
    for (let h = 0; h < 24; h++) await tick(w.env, at(d, h));
    if (w.sent.length > n) days.push(i);
    assert.ok(w.sent.length - n <= 1);
  }
  assert.deepEqual(days, [3, 7, 14, 30]);
  assert.match(w.sent[0].body.text, /Низ[\s\S]*Присед: было 80×8, пора 85 кг/);
});
test("off, blocked, quiet week, been today: nothing", () => {
  const n = at("2026-12-24", 18), p = o => plan(base({ lastW: "2026-12-20", ...o }), n);
  assert.ok(p({}));
  assert.equal(p({ quiet: "2026-12-30" }), null);
  assert.equal(p({ lastW: "2026-12-24" }), null);
  assert.equal(p({ last: "2026-12-24" }), null);
});
test("days: only on the program's days", () => {
  const u = base({ mode: "days", days: { 3: "Низ" }, lastW: "2026-12-23" });
  assert.ok(plan(u, at("2026-12-24", 18)));assert.equal(plan(u, at("2026-12-25", 18)), null);
});
test("Sunday summary: only with visits, three lines at most, once", async () => {
  const up = ["a", "b", "c", "d"].map((n, i) => ({ n, now: "60 кг × 10", r: i === 3 }));
  const w = world(base({ lastW: "2026-12-26", wr: { "2026-12-22": { n: 5, up }, "2026-12-26": { n: 0, ci: 1 } } }));
  for (let h = 0; h < 24; h++) await tick(w.env, at("2026-12-27", h));
  assert.equal(w.sent.length, 1);
  assert.match(w.sent[0].body.text, /^Неделя: 2 тренировки\.\n\nПрибавил:\n🏆 d — 60×10\n• a — 60×10\n• b — 60×10\n\nДальше/);
});
test("a record of the previous version works and keeps its settings", async () => {
  const w = world({ id: 7, news: NEWS.id, on: true, fun: true, hour: 9, tz: -180, days: { 0: "Верх" }, lastW: "2026-12-20", mood: { k: "go", d: "2026-12-20" }, extra: { d: "2026-12-24", w: "Верх" }, rep: { date: "2026-12-20", due: 1, n: 3 }, funAt: 1, seen: { rm: [1] } });
  await tick(w.env, at("2026-12-24", 6));
  assert.equal(w.sent.length, 1);
  const u = w.user();
  assert.deepEqual([u.on, u.hour, u.tz, u.days[0], u.funAt, u.rep, u.mood], [true, 9, -180, "Верх", undefined, undefined, undefined]);
  const off = world({ id: 7, news: NEWS.id, on: false, hour: 9, lastW: "2026-12-01" });
  await tick(off.env, at("2026-12-24", 9));assert.equal(off.sent.length, 0);
});
test("«Уже был» edits the message, reaches the app once, can be undone", async () => {
  const w = world(base({ lastW: "2026-12-01", next: { w: "Низ", then: "Верх" } }));
  await hook(w.env, press("n:was:" + todayIso));
  assert.deepEqual(w.sent.map(s => s.method), ["answerCallbackQuery", "editMessageText"]);
  assert.deepEqual([w.user().visits, w.user().lastW, w.user().next.w], [[todayIso], todayIso, "Верх"]);
  const sync = async extra => (await post(w.env, "/sync", { initData: initData(), on: true, hour: 18, tz: 0, days: {}, ...extra })).json();
  assert.deepEqual((await sync()).visits, [todayIso]);
  assert.deepEqual((await sync({ got: [todayIso] })).visits, []);
  await hook(w.env, press("n:undo:" + todayIso));
  assert.equal(w.user().lastW, todayIso);   /* already in the journal: undone only there */
});
test("undo before the app took it", async () => {
  const w = world(base({}));
  await hook(w.env, press("n:was:" + todayIso));await hook(w.env, press("n:undo:" + todayIso));
  assert.deepEqual([w.user().visits, w.user().lastW], [[], undefined]);
});
test("old buttons, words in the chat", async () => {
  const w = world(base({}));
  await hook(w.env, press("a:sick:2026-12-20"));assert.ok(w.user().quiet);
  const say = text => hook(w.env, { message: { chat: { id: 7, type: "private" }, from: { id: 7 }, text } });
  await say("не был сегодня");assert.equal(w.user().visits, undefined);
  await say("Был!");assert.deepEqual(w.user().visits, [todayIso]);
});
test("/workout from the old app version; deleting a day; no needless writes; bad signature", async () => {
  const w = world(base({})), body = { initData: initData(), tz: 0, date: todayIso, n: 4, c: 2, t: 9, up: [{ n: "Жим", now: "60 кг × 10", was: "x", d: "1" }], down: [], tips: [] };
  await post(w.env, "/workout", body);
  assert.equal(w.user().lastW, todayIso);
  const p = w.puts();await post(w.env, "/workout", body);assert.equal(w.puts(), p);
  await post(w.env, "/workout", { ...body, n: 0 });assert.equal(w.user().lastW, undefined);
  assert.equal((await post(w.env, "/sync", { initData: "hash=1&user=%7B%22id%22%3A7%7D" })).status, 403);
});
