/* A minimal MP4 writer for a silent H.264 clip: the header goes first, the samples follow as they are. */
const enc = new TextEncoder();
const u16 = n => [n >> 8 & 255, n & 255], u32 = n => [n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255];
const zero = n => new Array(n).fill(0);
function box(type, ...parts) {
  const body = parts.map(p => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const size = 8 + body.reduce((s, p) => s + p.length, 0), out = new Uint8Array(size);
  out.set(u32(size)); out.set(enc.encode(type), 4);
  let at = 8;
  for (const p of body) { out.set(p, at); at += p.length; }
  return out;
}
const MATRIX = [1, 0, 0, 0, 1, 0, 0, 0, 0x4000].flatMap((v, i) => u32(i === 8 ? 0x40000000 : v ? 0x10000 : 0));

/* Annex B access unit → {sps, pps, data}: data is length-prefixed, without the parameter sets */
export function sample(au) {
  const nals = [];
  let from = -1;
  for (let i = 0; i + 2 < au.length; i++) {
    if (au[i] || au[i + 1] || au[i + 2] !== 1) continue;
    if (from >= 0) nals.push(au.subarray(from, i && !au[i - 1] ? i - 1 : i));
    from = i + 3; i += 2;
  }
  if (from >= 0) nals.push(au.subarray(from));
  const res = { sps: null, pps: null, data: null }, keep = [];
  for (const n of nals) {
    const t = n[0] & 31;
    if (t === 7) res.sps = n.slice(); else if (t === 8) res.pps = n.slice(); else keep.push(n);
  }
  res.data = new Uint8Array(keep.reduce((s, n) => s + 4 + n.length, 0));
  let at = 0;
  for (const n of keep) { res.data.set(u32(n.length), at); res.data.set(n, at + 4); at += 4 + n.length; }
  return res;
}

/* everything before the samples. samples: [{size, dur (ms), key}] in order */
export function header({ w, h, sps, pps, samples }) {
  const total = samples.reduce((s, x) => s + x.dur, 0), bytes = samples.reduce((s, x) => s + x.size, 0);
  const runs = [];
  for (const s of samples) { const r = runs[runs.length - 1]; if (r && r[1] === s.dur) r[0]++; else runs.push([1, s.dur]); }
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const avcC = box("avcC", [1, sps[1], sps[2], sps[3], 0xFF, 0xE1], u16(sps.length), sps, [1], u16(pps.length), pps);
  const colr = box("colr", enc.encode("nclx"), u16(1), u16(1), u16(1), [0]);
  const avc1 = box("avc1", zero(6), u16(1), zero(16), u16(w), u16(h), u32(0x480000), u32(0x480000), u32(0), u16(1), zero(32), u16(24), [255, 255], avcC, colr);
  const ftyp = box("ftyp", enc.encode("isom"), u32(512), enc.encode("isomiso2avc1mp41"));
  const moov = offset => box("moov",
    box("mvhd", zero(12), u32(1000), u32(total), u32(0x10000), u16(0x100), zero(10), MATRIX, zero(24), u32(2)),
    box("trak",
      box("tkhd", [0, 0, 0, 3], zero(8), u32(1), zero(4), u32(total), zero(16), MATRIX, u32(w * 65536), u32(h * 65536)),
      box("mdia",
        box("mdhd", zero(12), u32(1000), u32(total), u16(0x55C4), u16(0)),
        box("hdlr", zero(8), enc.encode("vide"), zero(12), enc.encode("video\0")),
        box("minf", box("vmhd", [0, 0, 0, 1], zero(8)), box("dinf", box("dref", zero(4), u32(1), box("url ", [0, 0, 0, 1]))),
          box("stbl",
            box("stsd", zero(4), u32(1), avc1),
            box("stts", zero(4), u32(runs.length), runs.flatMap(r => [...u32(r[0]), ...u32(r[1])])),
            box("stss", zero(4), u32(keys.length), keys.flatMap(u32)),
            box("stsc", zero(4), u32(1), u32(1), u32(samples.length), u32(1)),
            box("stsz", zero(8), u32(samples.length), samples.flatMap(s => u32(s.size))),
            box("stco", zero(4), u32(1), u32(offset)))))));
  const size = ftyp.length + moov(0).length + 8, out = new Uint8Array(size);
  out.set(ftyp); out.set(moov(size), ftyp.length); out.set(u32(bytes + 8), size - 8); out.set(enc.encode("mdat"), size - 4);
  return out;
}
