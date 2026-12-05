// Erkennt Tonart und Tempo eines Songs – im Hintergrund, damit die Seite flüssig bleibt.
// Bekommt den Ton als einen Kanal mit etwa 11 kHz.
const MAJOR = ["C", "Cis", "D", "Es", "E", "F", "Fis", "G", "As", "A", "B", "H"];
const MINOR = ["c", "cis", "d", "es", "e", "f", "fis", "g", "gis", "a", "b", "h"];
// Wie gut passt jeder Ton zu Dur und Moll (Krumhansl)
const P_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const P_MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

// Schnelle Fourier-Transformation: Stärke je Frequenz
function spectrum(x, n, win) {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = x[i] * win[i];
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2, tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  const m = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) m[i] = Math.hypot(re[i], im[i]);
  return m;
}
const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
const corr = (a, b) => {
  const ma = a.reduce((s, v) => s + v, 0) / a.length, mb = b.reduce((s, v) => s + v, 0) / b.length;
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return n / Math.sqrt(da * db || 1);
};

export function tone(x, rate) {
  const N = 4096, win = hann(N), chroma = new Float64Array(12), frames = Math.floor(x.length / N), step = Math.max(1, Math.floor(frames / 400));
  const pc = new Int8Array(N / 2).fill(-1);
  for (let k = 1; k < N / 2; k++) { const f = (k * rate) / N; if (f >= 80 && f <= 2100) pc[k] = ((Math.round(12 * Math.log2(f / 440) + 69) % 12) + 12) % 12; }
  for (let f = 0; f < frames; f += step) {
    const m = spectrum(x.subarray(f * N, f * N + N), N, win), c = new Float64Array(12);
    // Nur deutliche Töne zählen (Spitzen im Spektrum), Rauschen von Schlagzeug nicht
    for (let k = 2; k < N / 2 - 1; k++) if (pc[k] >= 0 && m[k] > m[k - 1] && m[k] >= m[k + 1]) c[pc[k]] += m[k];
    const top = Math.max(...c);
    if (top > 0) for (let i = 0; i < 12; i++) chroma[i] += c[i] / top;
  }
  if (!chroma.some((v) => v > 0)) return "";
  let best = -2, name = "";
  for (let r = 0; r < 12; r++) {
    const rot = (p) => Array.from({ length: 12 }, (_, i) => p[(i - r + 12) % 12]);
    const a = corr(chroma, rot(P_MAJOR)), b = corr(chroma, rot(P_MINOR));
    if (a > best) { best = a; name = MAJOR[r] + "-Dur"; }
    if (b > best) { best = b; name = MINOR[r] + "-Moll"; }
  }
  return best > 0.15 ? name : "";
}

export function tempo(x, rate) {
  const N = 1024, H = 256, win = hann(N), fps = rate / H, n = Math.floor((x.length - N) / H);
  if (n < fps * 10) return 0; // unter 10 Sekunden lässt sich nichts sagen
  const env = new Float64Array(n);
  let prev = null, level = 0;
  for (let t = 0; t < n; t++) {
    const m = spectrum(x.subarray(t * H, t * H + N), N, win);
    for (let k = 0; k < m.length; k++) m[k] = Math.log1p(m[k] * 100);
    // Tiefe Töne (Bassdrum, Bass) tragen den Takt, darum zählen sie mehr
    if (prev) { let s = 0; for (let k = 2; k < 200; k++) { s += Math.max(0, m[k] - prev[k]) * (k < 20 ? 4 : 1); level += m[k]; } env[t] = s; }
    prev = m;
  }
  // Nur das Plötzliche zählt: gleitenden Durchschnitt abziehen
  const half = Math.round(fps / 4), on = new Float64Array(n);
  let sum = 0;
  for (let t = 0; t < n; t++) {
    sum += env[t]; if (t > 2 * half) sum -= env[t - 2 * half - 1];
    const c = t - half; if (c >= 0) on[c] = Math.max(0, env[c] - sum / Math.min(t + 1, 2 * half + 1));
  }
  const lo = Math.floor((fps * 60) / 200), hi = Math.ceil((fps * 60) / 60), score = new Float64Array(hi + 2), raw = [];
  for (let lag = lo; lag <= hi + 1; lag++) {
    let s = 0;
    for (let t = lag; t < n; t++) s += on[t] * on[t - lag];
    const bpm = (60 * fps) / lag;
    raw.push(s / (n - lag));
    score[lag] = (s / (n - lag)) * Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2); // leichte Vorliebe für übliche Tempi
  }
  // Ohne klaren Takt (Dauerton, freies Spiel) lieber kein Tempo als ein falsches
  const mean = raw.reduce((x, v) => x + v, 0) / raw.length, change = env.reduce((x, v) => x + v, 0) / (level || 1);
  if (!(Math.max(...raw) > mean * 1.4) || change < 0.02) return 0;
  let at = lo;
  for (let lag = lo; lag <= hi; lag++) if (score[lag] > score[at]) at = lag;
  if (!(score[at] > 0)) return 0;
  const a = score[at - 1] ?? 0, b = score[at], c = score[at + 1] ?? 0, d = a - 2 * b + c, exact = d ? at + (0.5 * (a - c)) / d : at;
  return Math.round((60 * fps) / exact);
}

globalThis.onmessage = ({ data: { x, rate } }) => {
  let t = "", b = 0;
  try { t = tone(x, rate); } catch { /* dann eben ohne */ }
  try { b = tempo(x, rate); } catch { /* dann eben ohne */ }
  postMessage({ tone: t, bpm: b });
};
