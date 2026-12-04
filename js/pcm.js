// Liest unkomprimierten Ton (WAV, AIFF) bitgenau und packt ihn verlustfrei als FLAC: gleicher Klang, kleinere Datei.
const tag = (d, o) => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3));

// Gibt { rate, ch, bits, float, big, at, len } zurück oder null, wenn die Datei anders aufgebaut ist.
export function parse(buffer) {
  const d = new DataView(buffer), end = d.byteLength, aiff = end > 12 && tag(d, 0) === "FORM" && /AIF[FC]/.test(tag(d, 8));
  if (end < 44 || !(aiff || (tag(d, 0) === "RIFF" && tag(d, 8) === "WAVE"))) return null;
  let f = null;
  for (let o = 12; o + 8 <= end;) {
    const id = tag(d, o), size = d.getUint32(o + 4, !aiff), b = o + 8;
    if (id === "fmt " && b + 16 <= end) {
      let kind = d.getUint16(b, true);
      if (kind === 0xfffe && size >= 26) kind = d.getUint16(b + 24, true);
      if (kind !== 1 && kind !== 3) return null;
      f = { rate: d.getUint32(b + 4, true), ch: d.getUint16(b + 2, true), bits: d.getUint16(b + 14, true), float: kind === 3, big: false };
    } else if (id === "COMM" && b + 18 <= end) {
      const type = tag(d, 8) === "AIFC" ? tag(d, b + 18) : "NONE";
      if (!["NONE", "twos", "sowt", "fl32", "FL32"].includes(type)) return null;
      f = { rate: Math.round(d.getUint32(b + 10) * 2 ** (d.getUint16(b + 8) - 16383 - 31)), ch: d.getUint16(b), bits: d.getUint16(b + 6), float: /fl32/i.test(type), big: type !== "sowt" };
    } else if (id === "data" || id === "SSND") {
      const at = id === "SSND" ? b + 8 + d.getUint32(b) : b, step = f && f.ch * (f.bits >> 3), len = Math.min(size - (at - b), end - at);
      if (!f || !(f.float ? f.bits === 32 : [16, 24, 32].includes(f.bits)) || f.ch < 1 || f.ch > 2 || len < step) return null;
      return { ...f, at, len: len - (len % step) };
    }
    o = b + size + (size & 1);
  }
  return null;
}

// Ganze Zahlen je Kanal. Mehr als 24 Bit kann kein Browser abspielen, darum wird dort auf 24 Bit gerundet.
export function samples(buffer, f) {
  const d = new DataView(buffer, f.at, f.len), w = f.bits >> 3, n = f.len / w / f.ch, out = Array.from({ length: f.ch }, () => new Int32Array(n)), le = !f.big, top = 8388607;
  for (let i = 0, o = 0; i < n; i++) for (let c = 0; c < f.ch; c++, o += w) {
    out[c][i] = f.float ? Math.max(-top - 1, Math.min(top, Math.round(d.getFloat32(o, le) * 8388608))) : w === 2 ? d.getInt16(o, le)
      : w === 4 ? Math.min(top, Math.round(d.getInt32(o, le) / 256)) : le ? d.getUint16(o, true) | (d.getInt8(o + 2) << 16) : (d.getInt8(o) << 16) | d.getUint16(o + 1);
  }
  return { channels: out, bits: f.bits === 16 ? 16 : 24, rate: f.rate };
}

// AIFF kennt nicht jeder Browser: derselbe Ton als WAV.
export function toWav({ channels, bits, rate }) {
  const ch = channels.length, w = bits >> 3, n = channels[0].length, size = n * ch * w, d = new DataView(new ArrayBuffer(44 + size));
  const put = (o, s) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  put(0, "RIFF"); d.setUint32(4, 36 + size, true); put(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true);
  d.setUint32(24, rate, true); d.setUint32(28, rate * ch * w, true); d.setUint16(32, ch * w, true); d.setUint16(34, bits, true); put(36, "data"); d.setUint32(40, size, true);
  for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < ch; c++, o += w) { const v = channels[c][i]; if (w === 2) d.setInt16(o, v, true); else { d.setUint16(o, v & 0xffff, true); d.setInt8(o + 2, v >> 16); } }
  return d.buffer;
}

// ---------- FLAC ----------
const BLOCK = 4096;
const CRC8 = new Uint8Array(256), CRC16 = new Uint16Array(256);
for (let i = 0; i < 256; i++) {
  let a = i, b = i << 8;
  for (let k = 0; k < 8; k++) { a = a & 128 ? (a << 1) ^ 7 : a << 1; b = b & 32768 ? (b << 1) ^ 0x8005 : b << 1; }
  CRC8[i] = a; CRC16[i] = b;
}
class Bits {
  constructor(n) { this.b = new Uint8Array(n); this.p = 0; this.acc = 0; this.n = 0; }
  put(v, bits) {
    while (bits > 0) {
      const take = Math.min(8 - this.n, bits);
      bits -= take;
      this.acc = (this.acc << take) | ((v >>> bits) & ((1 << take) - 1)); this.n += take;
      if (this.n === 8) { this.b[this.p++] = this.acc; this.acc = 0; this.n = 0; }
    }
  }
  unary(q) { for (; q >= 24; q -= 24) this.put(0, 24); this.put(1, q + 1); }
  align() { if (this.n) this.put(0, 8 - this.n); }
}

// Sagt jeden Wert aus den vorigen voraus und speichert nur den Unterschied.
function plan(x, n, bits) {
  let first = true;
  for (let i = 1; i < n && first; i++) first = x[i] === x[0];
  if (first) return { order: -1, size: bits, x, bits };
  let best = null, r = x;
  for (let order = 0; order <= 4 && order < n; order++) {
    if (order) { const prev = r; r = new Int32Array(n); for (let i = order; i < n; i++) r[i] = prev[i] - prev[i - 1]; }
    let sum = 0;
    for (let i = order; i < n; i++) sum += Math.abs(r[i]);
    if (!best || sum < best.sum) best = { order, sum, r };
  }
  // Je Abschnitt die passende Wortlänge
  const parts = n === BLOCK ? 16 : 1, len = n / parts, ks = [];
  let size = best.order * bits + 16;
  for (let p = 0; p < parts; p++) {
    const from = p ? p * len : best.order, to = (p + 1) * len, m = to - from;
    let sum = 0; for (let i = from; i < to; i++) { const v = best.r[i]; sum += v < 0 ? -2 * v - 1 : 2 * v; }
    let k = Math.max(0, Math.min(30, Math.floor(Math.log2(sum / m + 1e-9)))), cost = Infinity;
    for (let t = Math.max(0, k - 1); t <= Math.min(30, k + 1); t++) {
      let c = m * (t + 1); for (let i = from; i < to; i++) { const v = best.r[i]; c += (v < 0 ? -2 * v - 1 : 2 * v) >>> t; }
      if (c < cost) { cost = c; k = t; }
    }
    ks.push(k); size += cost + 5;
  }
  return size >= n * bits ? { order: -2, size: n * bits, x, bits } : { order: best.order, size, r: best.r, ks, len, x, bits };
}
function write(o, s, n) {
  const v = (x) => o.put(x, s.bits);
  if (s.order === -1) { o.put(0, 8); v(s.x[0]); return; }
  if (s.order === -2) { o.put(2, 8); for (let i = 0; i < n; i++) v(s.x[i]); return; }
  o.put((8 + s.order) << 1, 8);
  for (let i = 0; i < s.order; i++) v(s.x[i]);
  o.put(1, 2); o.put(Math.log2(s.ks.length), 4);
  s.ks.forEach((k, p) => {
    o.put(k, 5);
    for (let i = p ? p * s.len : s.order, to = (p + 1) * s.len; i < to; i++) { const x = s.r[i], u = x < 0 ? -2 * x - 1 : 2 * x; o.unary(u >>> k); o.put(u, k); }
  });
}

export function flac({ channels, bits, rate }, progress = () => {}) {
  const total = channels[0].length, ch = channels.length, out = [], points = [];
  const RATES = { 44100: 9, 48000: 10, 88200: 1, 96000: 11, 176400: 2, 192000: 3 };
  let pos = 0;
  for (let at = 0, no = 0; at < total; at += BLOCK, no++) {
    const n = Math.min(BLOCK, total - at), part = channels.map((c) => c.subarray(at, at + n));
    let subs = part.map((x) => plan(x, n, bits)), mode = ch - 1;
    if (ch === 2) {
      const mid = new Int32Array(n), side = new Int32Array(n);
      for (let i = 0; i < n; i++) { mid[i] = (part[0][i] + part[1][i]) >> 1; side[i] = part[0][i] - part[1][i]; }
      const M = plan(mid, n, bits), S = plan(side, n, bits + 1), [L, R] = subs;
      const ways = [[1, L, R], [8, L, S], [9, S, R], [10, M, S]].sort((a, b) => a[1].size + a[2].size - b[1].size - b[2].size)[0];
      mode = ways[0]; subs = ways.slice(1);
    }
    const o = new Bits(n * ch * 5 + 64);
    o.put(0xfff8, 16); o.put(n === BLOCK ? 12 : 7, 4); o.put(RATES[rate] ?? 0, 4); o.put(mode, 4); o.put(bits === 16 ? 4 : 6, 3); o.put(0, 1);
    if (no < 128) o.put(no, 8); else if (no < 2048) { o.put(192 | (no >> 6), 8); o.put(128 | (no & 63), 8); }
    else if (no < 65536) { o.put(224 | (no >> 12), 8); o.put(128 | ((no >> 6) & 63), 8); o.put(128 | (no & 63), 8); }
    else { o.put(240 | (no >> 18), 8); for (const s of [12, 6, 0]) o.put(128 | ((no >> s) & 63), 8); }
    if (n !== BLOCK) o.put(n - 1, 16);
    let c = 0; for (let i = 0; i < o.p; i++) c = CRC8[c ^ o.b[i]];
    o.put(c, 8);
    for (const s of subs) write(o, s, n);
    o.align();
    c = 0; for (let i = 0; i < o.p; i++) c = ((c << 8) & 0xffff) ^ CRC16[(c >> 8) ^ o.b[i]];
    o.put(c, 16);
    if (at >= points.length * 5 * rate) points.push([at, pos, n]); // alle 5 Sekunden ein Sprungziel, damit Spulen schnell geht
    out.push(o.b.slice(0, o.p)); pos += o.p;
    if (no % 50 === 0) progress(at / total);
  }
  const h = new Bits(64 + points.length * 18), full = (v) => { h.put(Math.floor(v / 2 ** 32), 32); h.put(v >>> 0, 32); };
  h.put(0x664c6143, 32); h.put(0, 8); h.put(34, 24); h.put(BLOCK, 16); h.put(BLOCK, 16); h.put(0, 24); h.put(0, 24);
  h.put(rate, 20); h.put(ch - 1, 3); h.put(bits - 1, 5); h.put(Math.floor(total / 2 ** 32), 4); h.put(total >>> 0, 32);
  for (let i = 0; i < 4; i++) h.put(0, 32);
  h.put(0x83, 8); h.put(points.length * 18, 24);
  for (const [a, b, n] of points) { full(a); full(b); h.put(n, 16); }
  return [h.b.slice(0, h.p), ...out];
}
