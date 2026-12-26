/* One album per person: a Durable Object with its own small database. It keeps only the Telegram ids of the photos,
   never the pictures. Before/after pictures and clips are built here step by step in alarm(): the free plan gives
   an object 30 s of CPU per call, so a clip is encoded STEP photos at a time and the frames wait in the database. */
import { sample, header } from "./mp4.js";

const STEP = 15;                /* photos per call: two requests each, 50 are allowed */
const TRIES = 6;
const PANEL = [720, 960], VIDEO_H = 960, HOLD_FIRST = 800, HOLD_LAST = 1500, TICK = 200;
const MIN_VIDEO = 3, MAX_VIDEO = 400, MAX_BYTES = 48e6;   /* photos in a clip; Telegram takes up to 50 MB */

/* ---------- pure parts ---------- */
const ymAdd = (ym, n) => { const [y, m] = ym.split("-").map(Number), t = y * 12 + m - 1 + n; return String(Math.floor(t / 12)).padStart(4, "0") + "-" + String(t % 12 + 1).padStart(2, "0"); };
const ymDiff = (a, b) => { const [y, m] = a.split("-").map(Number), [Y, M] = b.split("-").map(Number); return (Y - y) * 12 + M - m; };
const TITLE = { 1: "Месяц", 3: "3 месяца", 6: "Полгода", 12: "Год" };
/* what is due on the first of a month: the past month always, 3/6/12 months counted from the person's own start.
   A start after the 15th counts from the next month, but its photos still belong to the first period. */
export function periods(first, day) {
  const now = day.slice(0, 7), start = first.slice(8) > "15" ? ymAdd(first.slice(0, 7), 1) : first.slice(0, 7), n = ymDiff(start, now);
  const out = [{ k: 1, title: TITLE[1], from: ymAdd(now, -1) + "-01", to: now + "-01" }];
  for (const k of [3, 6, 12]) if (n > 0 && n % k === 0) {
    const from = ymAdd(now, -k);
    out.push({ k, title: TITLE[k], from: from === start ? first : from + "-01", to: now + "-01" });
  }
  return out;
}
/* several years of photos: evenly thinned, the first and the last stay */
export const thin = (list, max) => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.round(i * (list.length - 1) / (max - 1))]));
/* the longer the clip, the faster it runs: a month ≈ 7 s, 3 months ≈ 14 s, a year ≈ 30 s */
export const perPhoto = n => Math.round(1100 * Math.pow(n, 0.56) / n);
/* the same picture is repeated every 200 ms at most: players dislike very long frames */
export function beats(ms) { const n = Math.max(1, Math.ceil(ms / TICK)), d = Math.round(ms / n); return new Array(n).fill(d); }
export const dayText = d => d.split("-").reverse().join(".");
export const kgText = kg => String(Math.round(kg * 10) / 10).replace(".", ",");
export function caption(title, a, b, note) {
  const kg = a.kg && b.kg ? `\n${kgText(a.kg)} → ${kgText(b.kg)} кг` : "";
  return `${title}: ${dayText(a.day)} → ${dayText(b.day)}${kg}${note ? "\n\n" + note : ""}`;
}
/* the usual shape of the person's photos, between 9:16 and 3:4 */
export function videoWidth(list) {
  const r = list.map(p => p.w / p.h).sort((a, b) => a - b)[list.length >> 1];
  return Math.round(Math.min(0.75, Math.max(0.5625, r)) * VIDEO_H / 16) * 16;
}

/* ---------- the picture module ---------- */
let wasm = null, lib = null;
export function useMedia(module) { wasm = module; lib = null; }
function media() {
  if (!lib) { lib = new WebAssembly.Instance(wasm, {}).exports; lib._initialize(); }
  return lib;
}
function pass(bytes, fn) {
  const m = media(), p = m.mem(bytes.length);
  if (!p) throw new Error("out of memory");
  new Uint8Array(m.memory.buffer, p, bytes.length).set(bytes);
  try { return fn(p, bytes.length); } finally { m.done(p); }
}
function result(len, what) {
  const m = media();
  if (!len) throw new Error(what + " failed");
  return new Uint8Array(m.memory.buffer, m.out_ptr(), len).slice();
}
const utf = new TextEncoder();
const label = (t, x, y, px, right) => pass(utf.encode(t), (p, n) => media().label(p, n, x, y, px, right ? 1 : 0));
function drawPhoto(jpg, x, y, w, h, p, word) {
  if (!pass(jpg, (q, n) => media().photo(q, n, x, y, w, h))) return false;
  const pad = 32, base = y + h - 36, sh = word ? 210 : 150;
  media().shade(x, y + h - sh, w, sh);
  label(dayText(p.day), x + pad, base, 50);
  if (p.kg) label(kgText(p.kg) + " кг", x + w - pad, base, 50, true);
  if (word) label(word, x + pad, base - 56, 84);
  return true;
}
export function collage(a, b) {
  const [w, h] = PANEL, gap = 8;
  if (!media().canvas(w * 2 + gap, h)) throw new Error("out of memory");
  if (!drawPhoto(a.jpg, 0, 0, w, h, a, "ДО") || !drawPhoto(b.jpg, w + gap, 0, w, h, b, "ПОСЛЕ")) throw new Error("unreadable photo");
  return result(media().jpeg(88), "jpeg");
}
/* encodes a run of photos; no awaits inside: the module is shared by all albums of this isolate */
export function encode(photos, w, qp, durOf) {
  const m = media(), out = [];
  let sps = null, pps = null;
  if (!m.canvas(w, VIDEO_H) || !m.enc_open(w, VIDEO_H)) throw new Error("encoder failed");
  for (const p of photos) {
    if (!drawPhoto(p.jpg, 0, 0, w, VIDEO_H, p)) continue;   /* an unreadable photo is left out */
    for (const dur of beats(durOf(p))) {
      const key = !out.length, s = sample(result(m.enc_frame(key ? 1 : 0, qp), "encode"));
      if (s.sps) { sps = s.sps; pps = s.pps; }
      out.push({ data: s.data, dur, key });
    }
  }
  return { frames: out, sps, pps };
}

/* ---------- the album ---------- */
export class Album {
  constructor(state, env) {
    this.state = state; this.env = env; this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS photos(day TEXT PRIMARY KEY, fid TEXT NOT NULL, w INTEGER, h INTEGER, kg REAL, grp TEXT)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, chat INTEGER, title TEXT, note TEXT, list TEXT, video INTEGER, done INTEGER DEFAULT 0, tries INTEGER DEFAULT 0, sps BLOB, pps BLOB)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS frames(job INTEGER, i INTEGER, dur INTEGER, key INTEGER, size INTEGER, data BLOB, PRIMARY KEY(job, i))");
  }
  rows(q, ...a) { return this.sql.exec(q, ...a).toArray(); }
  info() { return this.rows("SELECT COUNT(*) n, MIN(day) first, MAX(day) last FROM photos")[0]; }

  async fetch(req) {
    const b = await req.json(), op = new URL(req.url).pathname.slice(1);
    if (!["add", "weigh", "remove", "stats", "look", "month", "now"].includes(op)) return Response.json({ error: "unknown" }, { status: 404 });
    return Response.json(await this[op](b));
  }
  /* one photo a day: a new one replaces it; of several sent together the first stays */
  add({ day, fid, w, h, kg, grp }) {
    const old = this.rows("SELECT grp, kg FROM photos WHERE day = ?", day)[0];
    if (old && grp && old.grp === grp) return { ...this.info(), skip: true };
    this.sql.exec("INSERT OR REPLACE INTO photos(day, fid, w, h, kg, grp) VALUES(?,?,?,?,?,?)", day, fid, w, h, kg || (old && old.kg) || null, grp || null);
    return { ...this.info(), replaced: !!old };
  }
  weigh({ day, kg }) { return { ok: this.rows("UPDATE photos SET kg = ? WHERE day = ? RETURNING day", kg, day).length > 0 }; }
  remove({ day }) { this.sql.exec("DELETE FROM photos WHERE day = ?", day); return this.info(); }
  stats() { return { ...this.info(), busy: this.rows("SELECT COUNT(*) n FROM jobs")[0].n > 0 }; }

  /* one photo to show: the first, the last, next to a day, or that day itself (if it is gone — the nearest) */
  look({ to, day }) {
    const one = (where, order, ...a) => this.rows(`SELECT day, fid, kg FROM photos ${where} ORDER BY day ${order} LIMIT 1`, ...a)[0];
    const older = () => one("WHERE day < ?", "DESC", day), newer = eq => one(`WHERE day ${eq ? ">=" : ">"} ?`, "ASC", day);
    const photo = { first: () => one("", "ASC"), last: () => one("", "DESC"), prev: older, next: () => newer(), at: () => newer(true) }[to]() || one("", to === "prev" ? "ASC" : "DESC");
    return photo ? { photo, n: this.info().n, i: this.rows("SELECT COUNT(*) n FROM photos WHERE day <= ?", photo.day)[0].n } : { n: 0 };
  }
  async month({ chat, day, note }) {
    const { first } = this.info();
    let n = 0;
    for (const p of first ? periods(first, day) : []) {
      let list = this.rows("SELECT day, fid, w, h, kg FROM photos WHERE day >= ? AND day < ? ORDER BY day", p.from, p.to);
      /* one photo a month: compared with the one before it */
      if (p.k === 1 && list.length === 1) list = this.rows("SELECT day, fid, w, h, kg FROM photos WHERE day < ? ORDER BY day DESC LIMIT 1", p.from).concat(list);
      if (list.length > 1) { this.job(chat, p.title, n ? "" : note, list, p.k > 1); n++; }
    }
    if (n) await this.wake(0);
    return { jobs: n };
  }
  async now({ chat }) {
    const list = this.rows("SELECT day, fid, w, h, kg FROM photos ORDER BY day");
    if (this.stats().busy) { await this.wake(0); return { busy: true }; }
    if (list.length < 2) return { few: true };
    this.job(chat, "С первого фото", "", list, true);
    await this.wake(0);
    return { jobs: 1 };
  }
  job(chat, title, note, list, video) {
    if (video) list = thin(list, MAX_VIDEO);
    let kg = null;
    for (const p of list) { kg = p.kg || kg; p.seen = kg; }   /* in a clip the last known weight stays, or it would blink */
    this.sql.exec("INSERT INTO jobs(chat, title, note, list, video) VALUES(?,?,?,?,?)", chat, title, note || "", JSON.stringify(list), video && list.length >= MIN_VIDEO ? 1 : 0);
  }
  wake(ms) { return this.state.storage.setAlarm(Date.now() + ms); }

  async alarm() {
    const job = this.rows("SELECT * FROM jobs ORDER BY id LIMIT 1")[0];
    if (!job) return;
    /* counted before the work: a call killed for CPU time leaves no other trace */
    this.sql.exec("UPDATE jobs SET tries = tries + 1 WHERE id = ?", job.id);
    let pause = 0;
    try {
      if (job.tries >= TRIES) {
        this.drop(job.id);
        await this.tg("sendMessage", JSON.stringify({ chat_id: job.chat, text: `${job.title}: не получилось собрать. Фото на месте, попробуй позже через /photo.` }), "application/json");
      } else {
        const list = JSON.parse(job.list);
        if (job.video && job.done < list.length) await this.step(job, list);
        else { await this.send(job, list); this.drop(job.id); }
      }
    } catch (e) {
      console.log("album job failed", job.title, job.done, job.tries, e);
      pause = e.wait ? e.wait * 1000 : 15000 * 2 ** job.tries;
      if (e.gone || job.tries > TRIES) { this.drop(job.id); pause = 0; }   /* the bot is blocked: nobody to send to */
    }
    if (this.stats().busy) await this.wake(pause);
  }
  drop(id) { this.sql.exec("DELETE FROM frames WHERE job = ?", id); this.sql.exec("DELETE FROM jobs WHERE id = ?", id); }

  async step(job, list) {
    const part = list.slice(job.done, job.done + STEP), each = perPhoto(list.length);
    const got = (await Promise.all(part.map(async p => ({ ...p, kg: p.seen, jpg: await this.load(p.fid) })))).filter(p => p.jpg);
    const dur = p => each + (p.day === list[0].day ? HOLD_FIRST : 0) + (p.day === list[list.length - 1].day ? HOLD_LAST : 0);
    const { frames, sps, pps } = encode(got, videoWidth(list), list.length > 200 ? 30 : 27, dur);
    this.state.storage.transactionSync(() => {
      let i = this.rows("SELECT COUNT(*) n FROM frames WHERE job = ?", job.id)[0].n;
      for (const f of frames) this.sql.exec("INSERT INTO frames(job, i, dur, key, size, data) VALUES(?,?,?,?,?,?)", job.id, i++, f.dur, f.key ? 1 : 0, f.data.length, f.data);
      if (sps) this.sql.exec("UPDATE jobs SET sps = ?, pps = ? WHERE id = ?", sps, pps, job.id);
      this.sql.exec("UPDATE jobs SET done = ?, tries = 0 WHERE id = ?", job.done + part.length, job.id);
    });
  }

  async send(job, list) {
    const a = await this.nearest(list), b = await this.nearest(list.filter(p => !a || p.day > a.day).reverse());
    if (!a || !b) throw new Error("fewer than two photos can be opened");
    const text = caption(job.title, a, b, job.note), pic = collage(a, b);
    const frames = job.video ? this.rows("SELECT size, dur, key FROM frames WHERE job = ? ORDER BY i", job.id) : [];
    const bytes = frames.reduce((s, f) => s + f.size, 0);
    const big = bytes > MAX_BYTES;
    if (!frames.length || big) return this.upload("sendPhoto", { chat_id: job.chat, caption: text + (big ? "\n\nВидео вышло слишком тяжёлым для Telegram." : "") }, [["photo", "photo.jpg", "image/jpeg", [pic]]]);
    const w = videoWidth(list), head = header({ w, h: VIDEO_H, sps: new Uint8Array(job.sps), pps: new Uint8Array(job.pps), samples: frames });
    const sql = this.sql, id = job.id;
    const clip = { length: head.length + bytes, *[Symbol.iterator]() {   /* row by row: a whole clip would not fit the memory twice */
      yield head;
      for (let i = 0; i < frames.length; i++) yield new Uint8Array(sql.exec("SELECT data FROM frames WHERE job = ? AND i = ?", id, i).one().data);
    } };
    const group = [{ type: "photo", media: "attach://photo", caption: text },
      { type: "video", media: "attach://video", width: w, height: VIDEO_H, duration: Math.round(frames.reduce((s, f) => s + f.dur, 0) / 1000), supports_streaming: true }];
    return this.upload("sendMediaGroup", { chat_id: job.chat, media: JSON.stringify(group) }, [["photo", "photo.jpg", "image/jpeg", [pic]], ["video", "video.mp4", "video/mp4", clip]]);
  }
  async nearest(list) {
    for (const p of list.slice(0, 5)) { const jpg = await this.load(p.fid); if (jpg) return { ...p, jpg }; }
    return null;
  }

  /* ---------- Telegram ---------- */
  /* null — Telegram no longer has the photo; a network trouble throws and the step is repeated */
  async load(fid) {
    const f = await (await fetch(`https://api.telegram.org/bot${this.env.BOT_TOKEN}/getFile`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ file_id: fid }) })).json();
    if (!f.ok) { if (f.error_code === 400 || f.error_code === 404) return null; throw fail("getFile", f); }
    const r = await fetch(`https://api.telegram.org/file/bot${this.env.BOT_TOKEN}/${f.result.file_path}`);
    if (!r.ok) throw new Error("file " + r.status);
    return new Uint8Array(await r.arrayBuffer());
  }
  async tg(method, body, type) {
    const r = await fetch(`https://api.telegram.org/bot${this.env.BOT_TOKEN}/${method}`, { method: "POST", headers: { "content-type": type }, body });
    const j = await r.json().catch(() => ({ ok: false, error_code: r.status }));
    if (!j.ok) throw fail(method, j);
    return j.result;
  }
  /* a streamed multipart form. files: [field, name, type, chunks]; chunks with .length in bytes or a list of one array */
  async upload(method, fields, files) {
    const edge = "shlepa" + crypto.randomUUID(), parts = [];
    for (const [k, v] of Object.entries(fields)) parts.push([utf.encode(`--${edge}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)]);
    for (const [field, name, type, chunks] of files) parts.push([utf.encode(`--${edge}\r\nContent-Disposition: form-data; name="${field}"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`)], chunks, [utf.encode("\r\n")]);
    parts.push([utf.encode(`--${edge}--\r\n`)]);
    const size = parts.reduce((s, p) => s + (Array.isArray(p) ? p[0].length : p.length), 0);
    const { readable, writable } = new FixedLengthStream(size), out = writable.getWriter();
    const feed = (async () => { for (const p of parts) for (const c of p) await out.write(c); await out.close(); })();
    const [res] = await Promise.all([this.tg(method, readable, "multipart/form-data; boundary=" + edge), feed]);
    return res;
  }
}
function fail(method, j) {
  const e = new Error(`${method}: ${j.error_code} ${j.description || ""}`);
  if (j.parameters && j.parameters.retry_after) e.wait = j.parameters.retry_after;
  if (j.error_code === 403) e.gone = true;
  return e;
}
