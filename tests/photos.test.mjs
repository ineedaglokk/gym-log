import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { compose, tick } from "../bot/worker.js";
import { Album, useMedia, periods, perPhoto, beats, thin, caption, videoWidth, encode } from "../bot/album.js";
import { parseKg, photoAsk, photoAnswer, nextResult } from "../bot/photos.js";
import { NEWS } from "../bot/lines.js";

const TOKEN = "1:test", at = (d, h) => Date.parse(d + "T" + String(h).padStart(2, "0") + ":05:00Z");
useMedia(new WebAssembly.Module(fs.readFileSync(new URL("../bot/media.wasm", import.meta.url))));
globalThis.FixedLengthStream = class extends TransformStream { constructor(n) { super(); this.size = n; } };

/* a fake Telegram, KV and Durable Object; one drawn gray JPEG stands for every photo */
const lib = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(new URL("../bot/media.wasm", import.meta.url))), {}).exports;
lib._initialize(); lib.canvas(96, 128);
const JPG = (() => { const n = lib.jpeg(80); return new Uint8Array(lib.memory.buffer, lib.out_ptr(), n).slice(); })();
function world(user) {
  const kv = new Map(user ? [["user:7", JSON.stringify({ news: NEWS.id, ...user })]] : []), sent = [], objects = new Map(), gone = new Set();
  const env = { BOT_TOKEN: TOKEN, KV: { get: async k => (kv.has(k) ? JSON.parse(kv.get(k)) : null), put: async (k, v) => { kv.set(k, v); },
    list: async () => ({ keys: [...kv.keys()].map(name => ({ name })), list_complete: true }) } };
  const w = { env, sent, gone, bad: null, fail: 0, alarm: null, user: () => JSON.parse(kv.get("user:7")) };
  env.ALBUM = { idFromName: x => x, get: id => {
    if (!objects.has(id)) {
      const db = new DatabaseSync(":memory:");
      const exec = (q, ...a) => { const rows = db.prepare(q).all(...a); return { toArray: () => rows, one: () => rows[0] }; };
      objects.set(id, new Album({ storage: { sql: { exec }, transactionSync: f => f(), setAlarm: async t => { w.alarm = t; } } }, env));
    }
    return { fetch: (url, o) => objects.get(id).fetch(new Request(url, o)) };
  } };
  w.run = async () => { let n = 0; while (w.alarm && n++ < 60) { w.alarm = null; await objects.get("7").alarm(); } };
  globalThis.fetch = async (url, o) => {
    const m = url.split("/").pop(), ok = x => Response.json({ ok: true, result: x || {} });
    if (url.includes("/file/")) return new Response(JPG);
    if (m === "getFile") { const f = JSON.parse(o.body).file_id; return gone.has(f) ? Response.json({ ok: false, error_code: 400 }) : ok({ file_path: "p/" + f }); }
    if (w.bad === m) return Response.json({ ok: false, error_code: 400, description: "bad" });
    if (typeof o.body === "string") { sent.push({ m, ...JSON.parse(o.body) }); return ok(); }
    const f = await new Response(o.body, { headers: o.headers }).formData();
    if (w.fail-- > 0) return Response.json({ ok: false, error_code: 502 });
    sent.push({ m, caption: f.get("caption") || JSON.parse(f.get("media"))[0].caption, photo: f.get("photo").size, video: f.get("video") && new Uint8Array(await f.get("video").arrayBuffer()) });
    return ok();
  };
  const secret = crypto.createHash("sha256").update("shlepa-hook:" + TOKEN).digest("hex").slice(0, 48);
  w.hook = async update => { let p; await worker.fetch(new Request("https://x/tg", { method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": secret }, body: JSON.stringify(update) }), env, { waitUntil: x => { p = x; } }); await p; return sent.filter(s => s.m !== "answerCallbackQuery").pop(); };
  w.msg = o => w.hook({ message: { date: Math.floor(Date.now() / 1000), chat: { id: 7, type: "private" }, from: { id: 7 }, ...o } });
  w.photo = (day, o) => w.msg({ photo: [{ file_id: "s", width: 90, height: 120 }, { file_id: "f" + day, width: 960, height: 1280 }], ...(day ? { forward_origin: { date: at(day, 12) / 1000 } } : {}), ...o });
  w.press = (data, photo) => w.hook({ callback_query: { id: "1", from: { id: 7 }, data, message: { message_id: 5, chat: { id: 7 }, ...(photo ? { photo: [{}] } : {}) } } });
  return w;
}
const today = new Date().toISOString().slice(0, 10);

test("weight: only a plain number is a weight", () => {
  assert.deepEqual(["82,5", "82.5 кг", " вес 101 ", "82", "8", "300", "82 на 5", "жим 82"].map(t => parseKg(t, true)), [82.5, 82.5, 101, 82, null, null, null, null]);
  assert.deepEqual(["вес 82,5 кг", "утро", "82.5"].map(t => parseKg(t)), [82.5, null, 82.5]);
});
test("periods: the month always, 3/6/12 from the person's own start", () => {
  const ks = (f, d) => periods(f, d).map(p => p.k);
  assert.deepEqual(ks("2026-10-05", "2027-01-01"), [1, 3]);
  assert.deepEqual(ks("2026-12-26", "2027-01-01"), [1]);       /* starts late in a month: counted from January */
  assert.deepEqual(ks("2026-12-26", "2027-03-01"), [1]);
  assert.deepEqual(periods("2026-12-26", "2027-04-01")[1], { k: 3, title: "3 месяца", from: "2026-12-26", to: "2027-04-01" });
  assert.deepEqual(ks("2026-01-01", "2026-07-01"), [1, 3, 6]);
  assert.deepEqual(ks("2026-01-01", "2027-01-01"), [1, 3, 6, 12]);
  assert.equal(periods("2025-05-01", "2027-01-01")[0].from, "2026-12-01");
});
test("pace, thinning, width, caption", () => {
  const sec = n => perPhoto(n) * n / 1000;
  assert.ok(sec(30) > 6 && sec(30) < 9 && sec(90) > 11 && sec(90) < 16 && sec(365) > 27 && sec(365) < 33);
  assert.ok(beats(1500).every(x => x <= 200));
  const l = thin(Array.from({ length: 1000 }, (_, i) => i), 400); assert.deepEqual([l.length, l[0], l[399]], [400, 0, 999]);
  assert.deepEqual([[3, 4], [9, 16], [16, 9]].map(([w, h]) => videoWidth([{ w, h }])), [720, 544, 720]);
  assert.equal(caption("Год", { day: "2026-01-02", kg: 90 }, { day: "2026-12-30", kg: 82.5 }), "Год: 02.01.2026 → 30.12.2026\n90 → 82,5 кг");
});
test("a photo: saved, weight by a number, replaced, several at once, deleted", async () => {
  const w = world({ id: 7, on: true });
  assert.match((await w.photo()).text, /твоё «до»[\s\S]*82,5[\s\S]*первое до\/после/);
  assert.match((await w.msg({ text: "82,5" })).text, /Записал 82,5 кг/);
  assert.match((await w.photo()).text, /Заменил/);
  await w.photo("2026-05-01", { media_group_id: "g", caption: "90 кг" });
  const n = w.sent.length; await w.photo("2026-05-01", { media_group_id: "g" }); assert.equal(w.sent.length, n);
  assert.deepEqual([w.user().ph.n, w.user().ph.first, w.user().ph.last], [2, "2026-05-01", today]);
  assert.match((await w.press("p:del:2026-05-01")).text, /Удалил/); assert.equal(w.user().ph.n, 1);
  assert.match((await w.press("p:now")).text, /хотя бы два/);
  assert.match((await w.msg({ document: { mime_type: "image/jpeg" } })).text, /не файлом/);
});
test("a failing album is not silent", async () => {
  const w = world({ id: 7 }); w.env.ALBUM.get = () => ({ fetch: async () => new Response("", { status: 500 }) });
  assert.match((await w.photo()).text, /Не смог сохранить/);
});
test("reminders: daily by default, the last day of a month, off, none after a photo", async () => {
  const days = async (u, from, n) => { const w = world({ id: 7, hour: 18, tz: 0, ...u }), out = [];
    for (let i = 0; i < n; i++) { const d = new Date(Date.parse(from) + i * 864e5).toISOString().slice(0, 10), k = w.sent.length; for (let h = 0; h < 24; h++) await tick(w.env, at(d, h)); assert.ok(w.sent.length - k <= 1); if (w.sent.length > k) out.push(d.slice(5)); }
    return { out, sent: w.sent }; };
  const d = await days({ started: true }, "2026-12-28", 5);
  assert.equal(d.out.length, 5); assert.match(d.sent[0].text, /^📸 Фото прогресса/); assert.doesNotMatch(d.sent[1].text, /прогресса/);
  for (const s of d.sent) { assert.match(s.text, /Отправь его прямо сюда, я жду\.$/); assert.deepEqual(s.reply_markup.inline_keyboard.flat().map(b => b.text), ["Меню фото", "Не напоминать"]); }
  assert.deepEqual((await days({ ph: { mode: "month", n: 1, first: "2026-10-01", res: "2027-01" } }, "2026-12-28", 10)).out, ["12-31"]);
  assert.deepEqual((await days({ ph: { mode: "off" } }, "2026-12-28", 5)).out, []);
  assert.deepEqual((await days({ on: false }, "2026-12-28", 5)).out, []);   /* «Молчать» in the app */
  assert.equal(photoAsk({ ph: { last: "2026-12-28", n: 1 } }, "2026-12-28"), null);
});
test("one message a day: joined to the training one and to the Sunday summary", () => {
  const u = { id: 7, on: true, hour: 18, tz: 0, lastW: "2026-12-20", next: { w: "Низ" }, ph: { hi: 1 } };
  const m = compose(u, at("2026-12-23", 18)); assert.match(m.text, /Низ[\s\S]*\n\n\S/); assert.equal(m.kb.inline_keyboard.length, 4);
  const s = { ...u, lastW: "2026-12-26", wr: { "2026-12-26": { n: 3 } } };
  assert.equal(compose(s, at("2026-12-27", 18)), null); assert.match(compose(s, at("2026-12-27", 19)).text, /^Неделя: 1/);
});
test("the first of a month: once, before/after and a clip; a lost photo and a failed send do not break it", async () => {
  const w = world({ id: 7, hour: 18, tz: 0, on: false });
  for (const d of ["2026-10-03", "2026-10-20", "2026-11-10", "2026-12-02", "2026-12-15", "2026-12-30"]) await w.photo(d);
  w.sent.length = 0; w.gone.add("f2026-12-30"); w.fail = 1;
  for (const h of [9, 12, 13, 18]) await tick(w.env, at("2027-01-01", h));
  await w.run();
  assert.deepEqual(w.sent.map(s => [s.m, s.caption.split("\n")[0]]), [["sendPhoto", "Месяц: 02.12.2026 → 15.12.2026"], ["sendMediaGroup", "3 месяца: 03.10.2026 → 15.12.2026"]]);
  const v = Buffer.from(w.sent[1].video); assert.equal(v.toString("latin1", 4, 8), "ftyp"); assert.ok(v.indexOf("moov") < v.indexOf("mdat"));
  assert.equal(w.user().ph.res, "2027-01");
});
test("one photo a month is compared with the one before it", async () => {
  const w = world({ id: 7 }); await w.photo("2026-11-30"); await w.photo("2026-12-31"); w.sent.length = 0;
  await tick(w.env, at("2027-01-01", 12)); await w.run();
  assert.match(w.sent[0].caption, /^Месяц: 30\.11\.2026 → 31\.12\.2026/);
});
test("cannot be built: says so and stops", async () => {
  const w = world({ id: 7 }); await w.photo("2026-11-30"); await w.photo("2026-12-31"); w.gone.add("f2026-11-30"); w.sent.length = 0;
  await w.press("p:now"); await w.run();
  assert.match(w.sent.pop().text, /не получилось собрать/);
  assert.match((await w.press("p:now")).text, /Собираю/);
});
test("the clip starts with a key frame; an unreadable photo is left out", () => {
  const p = (day, jpg) => ({ day, jpg, w: 3, h: 4 }), r = encode([p("2026-01-01", JPG), p("2026-01-02", new Uint8Array(50)), p("2026-01-03", JPG)], 720, 27, () => 100);
  assert.deepEqual(r.frames.map(f => f.key), [true, false]); assert.ok(r.sps && r.pps);
});
test("the message to everyone: once, by day, instead of that day's reminder, «Молчать» included, not to newcomers", async () => {
  for (const u of [{ on: true, hour: 18 }, { on: false }]) {
    const w = world({ id: 7, tz: 0, news: undefined, ...u });
    for (let h = 0; h < 24; h++) await tick(w.env, at("2026-12-26", h));
    assert.deepEqual(w.sent.map(s => s.text), [NEWS.text]); assert.equal(w.user().news, NEWS.id); assert.equal(w.user().on, u.on);
    await tick(w.env, at("2026-12-28", 12)); assert.equal(w.sent.length, 1);
  }
  const n = world(); await n.msg({ text: "/start" }); assert.equal(n.user().news, NEWS.id);
});
test("the answer to a photo says what is next and when", () => {
  assert.deepEqual(["2026-12-26", "2026-01-31", "2026-11-01"].map(nextResult), ["1 января", "1 февраля", "1 декабря"]);
  const a = photoAnswer({ n: 1 }, "2026-12-26", 82.5, "2026-12-26"); assert.match(a, /82,5 кг записал/); assert.doesNotMatch(a, /напиши числом/);
  assert.match(photoAnswer({ n: 5 }, "2026-12-26", null, "2026-12-26"), /^Есть, фото №5\. До\/после пришлю 1 января\.$/);
});
test("/photo and the button explain how", async () => {
  const w = world({ id: 7 });
  assert.match((await w.msg({ text: "/photo" })).text, /нажми скрепку[\s\S]*жду первое/);
  const a = await w.press("p:how"); assert.equal(a.m, "editMessageText"); assert.match(a.text, /нажми скрепку/);
});
const texts = a => a.reply_markup.inline_keyboard.flat().map(b => b.text);
test("menus: every screen has a way back or out; closing deletes, an old message only loses its buttons", async () => {
  const w = world({ id: 7 }); await w.photo("2026-12-01"); await w.photo("2026-12-05");
  for (const p of ["p:menu", "p:how", "p:freq", "p:mode-month", "p:now", "m:home", "m:week"]) { const a = await w.press(p); assert.equal(a.m, "editMessageText"); assert.ok(texts(a).includes("Закрыть"), p); assert.ok(p === "m:home" || texts(a).some(t => t.startsWith("«")), p); }
  assert.equal(w.user().ph.mode, "month"); assert.ok(texts(await w.press("p:freq")).includes("✓ Раз в месяц"));
  assert.equal((await w.press("m:close")).m, "deleteMessage"); w.bad = "deleteMessage"; assert.equal((await w.press("m:close")).m, "editMessageReplyMarkup");
  assert.match((await w.msg({ text: "/menu" })).text, /Главное меню/);
});
test("my photos: arrows, delete with a question, back to the text menu", async () => {
  const w = world({ id: 7 }); await w.photo("2026-12-01", { caption: "83 кг" }); await w.photo("2026-12-05"); await w.photo("2026-12-09");
  const pic = a => [a.m, a.media.media, a.media.caption.split("\n")[1]];
  let a = await w.press("p:see-last"); assert.deepEqual(pic(a), ["editMessageMedia", "f2026-12-09", "Фото 3 из 3"]); assert.ok(!texts(a).includes("▶️") && texts(a).includes("◀️"));
  a = await w.press("p:see-prev:2026-12-09", 1); assert.equal(a.media.media, "f2026-12-05"); assert.equal(texts(a).length, 7);
  a = await w.press("p:see-first:2026-12-05", 1); assert.match(a.media.caption, /^01\.12\.2026 · 83 кг/); assert.ok(!texts(a).includes("◀️"));
  a = await w.press("p:ask:2026-12-05", 1); assert.equal(a.m, "editMessageCaption"); assert.equal(w.user().ph.n, 3);
  a = await w.press("p:drop:2026-12-05", 1); assert.deepEqual(pic(a), ["editMessageMedia", "f2026-12-09", "Фото 2 из 2"]); assert.equal(w.user().ph.n, 2);
  w.sent.length = 0; await w.press("p:menu", 1); assert.deepEqual(w.sent.map(s => s.m), ["sendMessage", "deleteMessage", "answerCallbackQuery"]);
  await w.press("p:drop:2026-12-01", 1); w.sent.length = 0; await w.press("p:drop:2026-12-09", 1); assert.match(w.sent[0].text, /жду первое/);
  await w.photo("2026-12-01"); w.bad = "editMessageMedia"; w.sent.length = 0; await w.press("p:see-last"); assert.match(w.sent[0].text, /не показал/);
});
