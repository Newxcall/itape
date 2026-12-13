// Dateien vorbereiten (Wellenform, MP3-Umwandlung, Cover verkleinern) und die Hochladen-Seite.
import { call, upload } from "./api.js";
import { $, html, icon, store, toast, mb, openSheet, closeSheet } from "./util.js";
import { parse } from "./pcm.js";
import * as art from "./art.js";

const MAX = 50 * 1024 * 1024;
const TYPES = ["mp3", "wav", "flac", "m4a", "ogg", "oga", "opus", "aac", "aif", "aiff", "aifc"];
export const ACCEPT = TYPES.map((t) => "." + t).join() + ",audio/*";
const extOf = (f) => f.name.split(".").pop().toLowerCase();
export const isAudio = (f) => TYPES.includes(extOf(f)) || (f.type.startsWith("audio/") && !/midi?$/.test(f.type));

// ---------- Qualität ----------
// "voll" = ohne Verlust, sonst MP3 mit so vielen kbit/s
export const QUALITY = [["voll", "Ohne Qualitätsverlust"], ["320", "MP3, 320 kbit/s"], ["256", "MP3, 256 kbit/s"], ["192", "MP3, 192 kbit/s"], ["128", "MP3, 128 kbit/s"]];
export const quality = () => { const q = store.get("quality"); return QUALITY.some(([k]) => k === q) ? q : "320"; };
export function setQuality(q) {
  store.set("quality", q);
  for (const it of items) if (!it.sending) begin(it);
  draw();
}
export const qualityField = () => html`<div class="quality"><label class="field"><span>Qualität beim Hochladen</span><select id="quality">${QUALITY.map(([k, t]) => html`<option value="${k}" ${k === quality() ? "selected" : ""}>${t}</option>`)}</select></label>
  <p class="small muted">Ohne Verlust klingt der Song genau wie deine Datei, braucht aber 3- bis 5-mal so viel Platz und mobile Daten.</p></div>`;

// 48- und 96-kHz-Dateien bleiben bei 48 kHz, alles andere wird 44,1 kHz (mehr kann MP3 nicht).
async function sampleRate(file, ext) {
  const d = new DataView(await file.slice(0, 64).arrayBuffer());
  let r = 44100;
  if (ext === "wav" && d.byteLength > 28) r = d.getUint32(24, true);
  if (ext === "flac" && d.byteLength > 22) r = (d.getUint32(18) >>> 12);
  if (/^(ogg|oga|opus)$/.test(ext) && d.byteLength > 44) r = d.getUint32(28) === 0x4f707573 ? 48000 : d.getUint32(40, true);
  return r % 48000 === 0 && r ? 48000 : 44100;
}

function peaksOf(buf) {
  const N = 140, ch = buf.getChannelData(0), size = Math.floor(ch.length / N) || 1, step = Math.max(1, Math.floor(size / 400)), raw = [];
  for (let i = 0; i < N; i++) {
    let sum = 0, n = 0;
    for (let j = i * size; j < (i + 1) * size && j < ch.length; j += step) { sum += ch[j] * ch[j]; n++; }
    raw.push(Math.sqrt(sum / (n || 1)));
  }
  const top = Math.max(...raw) || 1;
  return raw.map((v) => Math.max(4, Math.round((v / top) * 100)));
}

const work = (file, data, move, onProgress, type) => new Promise((ok, no) => {
  const w = new Worker(new URL(file, import.meta.url), { type });
  w.onerror = (e) => { w.terminate(); no(new Error("Umwandeln fehlgeschlagen. " + (e.message ?? ""))); };
  w.onmessage = ({ data: d }) => { if (d.blob) { w.terminate(); ok(d.blob); } else onProgress(d.progress); };
  w.postMessage(data, move);
});
const toMp3 = (buf, kbps, onProgress) => {
  const left = buf.getChannelData(0).slice(), right = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : null;
  return work("mp3-worker.js", { left, right, rate: buf.sampleRate, kbps }, right ? [left.buffer, right.buffer] : [left.buffer], onProgress, "classic");
};
const pack = async (file, to, onProgress) => { const buffer = await file.arrayBuffer(); return work("pcm-worker.js", { buffer, to }, [buffer], onProgress, "module"); };

// kbit/s einer Datei, ohne das eingebettete Bild einer MP3 mitzuzählen
async function rateOf(file, sec) {
  const h = new Uint8Array(await file.slice(0, 10).arrayBuffer()), tag = h[0] === 73 && h[1] === 68 && h[2] === 51 ? (h[6] << 21) | (h[7] << 14) | (h[8] << 7) | h[9] : 0;
  return ((file.size - tag) * 8) / 1000 / (sec || 1);
}

// ---------- Tonart, Tempo, Lautheit ----------
// Lautheit ungefähr wie LUFS: Blöcke von 400 ms, leise Stellen zählen nicht mit.
function loudness(buf) {
  const n = Math.floor(buf.sampleRate * 0.4), chs = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i)), blocks = [];
  for (let at = 0; at + n <= chs[0].length; at += n) {
    let s = 0;
    for (const c of chs) for (let i = at; i < at + n; i += 2) s += c[i] * c[i];
    blocks.push(s / (chs.length * Math.ceil(n / 2)));
  }
  const loud = blocks.filter((p) => p > 1e-7), mean = (l) => l.reduce((a, p) => a + p, 0) / (l.length || 1);
  if (!loud.length) return null;
  const gated = loud.filter((p) => p > mean(loud) * 0.1);
  return Math.round(10 * Math.log10(mean(gated)) * 10) / 10;
}
// Einkanalig mit etwa 11 kHz reicht für Tonart und Tempo
function mono(buf) {
  const f = Math.max(1, Math.round(buf.sampleRate / 11025)), chs = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i)), n = Math.floor(chs[0].length / f), x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (const c of chs) for (let k = 0; k < f; k++) s += c[i * f + k]; x[i] = s / (f * chs.length); }
  return { x, rate: buf.sampleRate / f };
}
export async function measure(buf) {
  const loud = loudness(buf), { x, rate } = mono(buf);
  const r = await new Promise((ok) => {
    const w = new Worker(new URL("sound-worker.js", import.meta.url), { type: "module" }), end = (v) => { w.terminate(); ok(v); };
    w.onerror = () => end({}); w.onmessage = (e) => end(e.data);
    setTimeout(() => end({}), 60000);
    w.postMessage({ x, rate }, [x.buffer]);
  });
  return { tone: r.tone ?? "", bpm: r.bpm ?? 0, loud };
}
// Für alte Songs: Datei holen und messen
export async function measureFile(blob) {
  const buf = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer());
  return measure(buf);
}

let chain = Promise.resolve(); // nacheinander, sonst wird bei vielen großen WAVs der Arbeitsspeicher knapp
export const prepare = (file, onProgress = () => {}, stale = () => false) => (chain = chain.catch(() => {}).then(() => stale() ? null : prepareNow(file, quality(), onProgress)));
async function prepareNow(file, q, onProgress) {
  let ext = extOf(file);
  const full = q === "voll", raw = /^(wav|aif[fc]?)$/.test(ext) && parse(await file.arrayBuffer());
  if (ext !== "wav" && raw) { file = await pack(file, "wav", onProgress); ext = "wav"; } // AIFF kann nicht jeder Browser lesen
  let buf;
  try { buf = await new OfflineAudioContext(2, 1, await sampleRate(file, ext)).decodeAudioData(await file.arrayBuffer()); }
  catch {
    if (ext === "m4a" && file.size <= MAX) return { blob: file, ext, duration: 0, peaks: [], note: "Apple Lossless, spielt nur auf Apple-Geräten" };
    throw new Error("Diese Datei kann der Browser nicht lesen.");
  }
  const info = { duration: buf.duration, peaks: peaksOf(buf), ...await measure(buf).catch(() => ({})) };
  if (full && (raw || ["mp3", "m4a", "flac", "wav", "ogg", "oga", "opus", "aac"].includes(ext))) {
    const blob = raw ? await pack(file, "flac", onProgress) : file;
    if (blob.size > MAX) throw new Error(`Ohne Verlust hat der Song ${mb(blob.size)}, möglich sind 50 MB. Nimm eine MP3-Qualität oder exportiere ihn in 16 Bit.`);
    return { blob, ext: raw ? "flac" : /^o/.test(ext) ? "ogg" : ext, ...info, note: raw?.bits === 32 ? "auf 24 Bit gerundet" : "" };
  }
  // MP3 und M4A bleiben, wie sie sind, solange sie nicht größer sind als gewünscht. Nochmal umwandeln klingt nur schlechter.
  const kbps = full ? 320 : +q;
  if ((ext === "mp3" || ext === "m4a") && file.size <= MAX && await rateOf(file, buf.duration) <= kbps * 1.08) return { blob: file, ext, ...info };
  const blob = await toMp3(buf, kbps, onProgress);
  if (blob.size > MAX) throw new Error("Der Song ist zu lang für diese Qualität. Nimm eine kleinere.");
  return { blob, ext: "mp3", ...info, note: full ? "dieses Format geht nur so" : "" };
}

// Ausschnitt: von „from“ Sekunden an „len“ Sekunden, als MP3 mit 192 kbit/s, dazu die Wellenform
export async function cutClip(blob, from, len, onProgress = () => {}) {
  const src = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer());
  const a = Math.max(0, Math.floor(from * src.sampleRate)), b = Math.min(src.length, a + Math.floor(len * src.sampleRate));
  if (b - a < src.sampleRate) throw new Error("Der Ausschnitt ist zu kurz.");
  const out = new AudioBuffer({ length: b - a, numberOfChannels: Math.min(2, src.numberOfChannels), sampleRate: src.sampleRate }), fade = Math.min(src.sampleRate * 0.4, (b - a) / 4);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = src.getChannelData(c).slice(a, b);
    for (let i = 0; i < fade; i++) { const g = i / fade; d[i] *= g; d[d.length - 1 - i] *= g; } // weich ein- und ausblenden
    out.copyToChannel(d, c);
  }
  return { blob: await toMp3(out, 192, onProgress), peaks: peaksOf(out), len: out.duration };
}

export async function coverJpg(file) {
  let img;
  try { img = await createImageBitmap(file); } catch { throw new Error("Dieses Bild kann der Browser nicht lesen."); }
  const s = Math.min(img.width, img.height), c = document.createElement("canvas");
  c.width = c.height = 640;
  const g = c.getContext("2d");
  g.fillStyle = "#141416"; g.fillRect(0, 0, 640, 640);
  g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 640, 640);
  return new Promise((ok) => c.toBlob(ok, "image/jpeg", 0.86));
}

// ---------- Hochladen-Seite ----------
// Vorschlag für den Künstler, bis man selbst einen eingetippt hat
const maker = () => { const l = store.get("lib"); return l?.profile?.name ?? (l?.plan?.boss ? "Newcall" : ""); };
let target = null; // Playlist, in die neue Songs gleich mit hineinkommen
export const into = (p) => { target = p && { id: p.id, title: p.title, text: p.text }; };
let items = [], busy = false, seq = 0, done = async () => {};
export const onDone = (f) => { done = f; };
addEventListener("beforeunload", (e) => { if (items.length) e.preventDefault(); });

export function addFiles(files) {
  const list = [...files], image = list.find((f) => f.type.startsWith("image/")), audio = list.filter(isAudio);
  for (const file of audio) {
    const it = { n: ++seq, file, title: file.name.replace(/\.[^.]+$/, "").replace(/_/g, " "), artist: store.get("artist", maker()), notes: "", cover: null, art: art.random(items.at(-1)?.art ?? art.COUNT) };
    items.push(it); begin(it);
  }
  if (image) for (const it of items) if (!it.cover) setCover(it, image, true);
  if (!image && audio.length < list.length) toast("Das ist keine Musikdatei. Es gehen zum Beispiel MP3, WAV, FLAC, OGG und M4A.");
  draw();
}
// Datei für die gewählte Qualität vorbereiten. Ändert sich die Wahl, zählt nur der letzte Durchgang.
function begin(it) {
  const job = it.job = {}, old = () => it.job !== job || !items.includes(it);
  it.failed = false; update(it, "Wird vorbereitet", 0);
  const ready = it.ready = prepare(it.file, (p) => old() || update(it, "Wird umgewandelt", p), old);
  ready.then((r) => { if (!old() && !it.sending) update(it, ["Bereit", r.ext.toUpperCase(), mb(r.blob.size), r.note].filter(Boolean).join(", "), 0); }, (e) => { if (!old()) { it.failed = true; update(it, e.message, 0); } });
}
// Auswahl der Farbverläufe, im Hochladen und beim Bearbeiten
export const swatches = (on = -1) => html`<div class="swatches" role="radiogroup" aria-label="Farbverlauf">${Array.from({ length: art.COUNT }, (_, n) => html`<label><input class="sr" type="radio" name="art" value="${n}" aria-label="Farbverlauf ${n + 1}" ${n === on ? "checked" : ""}><img src="${art.url(n)}" alt=""></label>`)}</div>`;
const setCover = async (it, file, quiet) => {
  try { it.cover = await coverJpg(file); it.coverUrl = URL.createObjectURL(it.cover); draw(); } catch (e) { if (!quiet) toast(e.message); }
};
function update(it, status, p) {
  it.status = status; it.p = p;
  const el = $(`#up${it.n}`);
  if (el) { $(".st", el).textContent = status; $(".prog", el).style.setProperty("--p", p * 100 + "%"); }
}

export function view(room = "") {
  return html`<div class="head"><div><h1>Hochladen</h1>${target ? html`<p class="sub">${target.text ?? `In die Playlist „${target.title}“`}</p>` : ""}${room}</div></div>
    <div class="drop"><h2>${matchMedia("(hover: hover)").matches ? "Songs hierher ziehen" : "Songs auswählen"}</h2><p class="muted">MP3, WAV, FLAC, OGG, M4A und mehr. Auch mehrere auf einmal.</p>
      <label class="btn btn-ghost"><input class="sr" type="file" id="pick" multiple accept="${ACCEPT}">Dateien auswählen</label></div>
    ${qualityField()}
    <div id="ups"></div>`;
}
export function mount() {
  $("#pick").onchange = (e) => { addFiles(e.target.files); e.target.value = ""; };
  const box = $("#ups");
  box.oninput = (e) => {
    const it = items.find((x) => x.n === +e.target.closest(".up")?.dataset.n);
    if (it && e.target.name in { title: 1, artist: 1, notes: 1 }) { it[e.target.name] = e.target.value; if (e.target.name === "artist") store.set("artist", e.target.value); }
  };
  box.onchange = (e) => { if (e.target.type === "file" && e.target.files[0]) setCover(items.find((x) => x.n === +e.target.closest(".up").dataset.n), e.target.files[0]); };
  box.onclick = (e) => {
    if (e.target.closest("[data-go]")) send();
    const a = e.target.closest("[data-art]"), it = a && items.find((i) => i.n === +a.dataset.art);
    if (it) openSheet(html`<h2>Farbverlauf</h2>${swatches(it.cover ? -1 : it.art)}`).querySelector(".swatches").onclick = (c) => {
      if (c.target.name === "art") { it.art = +c.target.value; it.cover = it.coverUrl = null; closeSheet(); draw(); }
    };
    const x = e.target.closest("[data-drop]");
    if (x) { items = items.filter((i) => i.n !== +x.dataset.drop); draw(); }
  };
  draw();
}
function draw() {
  const box = $("#ups");
  if (!box) return;
  // Eingaben nicht unterbrechen: Cursor nach dem Neuzeichnen wiederherstellen
  const a = document.activeElement, keep = box.contains(a) && a.name ? [a.closest(".up").id, a.name, a.selectionStart] : null;
  box.innerHTML = html`${items.map((it) => html`<div class="up" id="up${it.n}" data-n="${it.n}">
      <div class="pics"><label class="pic"><input class="sr" type="file" accept="image/*" ${it.sending ? "disabled" : ""}><span class="cover"><img src="${it.coverUrl ?? art.url(it.art)}" alt=""></span>Bild wählen</label>
        ${it.sending ? "" : html`<button class="pic" data-art="${it.n}">Farben</button>`}</div>
      <div class="fields"><input name="title" aria-label="Titel" placeholder="Titel" value="${it.title}" ${it.sending ? "disabled" : ""}>
        <input name="artist" aria-label="Künstler" placeholder="Künstler" value="${it.artist}" ${it.sending ? "disabled" : ""}>
        <input name="notes" aria-label="Notizen" placeholder="Notizen (siehst nur du)" value="${it.notes}" ${it.sending ? "disabled" : ""}>
        <div class="prog" style="--p:${it.p * 100}%"><i></i></div>
        <div class="row-btns"><span class="st small muted" style="flex:1">${it.status}</span>${it.sending ? "" : html`<button class="icon" data-drop="${it.n}" aria-label="${it.title} entfernen">${icon("x")}</button>`}</div></div></div>`)}
    ${items.length ? html`<p style="margin-top:20px"><button class="btn btn-main" data-go ${busy ? "disabled" : ""}>${busy ? "Wird hochgeladen" : items.length > 1 ? items.length + " Songs hochladen" : "Song hochladen"}</button></p>` : ""}`;
  if (keep) { const el = $(`#${keep[0]} [name=${keep[1]}]`); el?.focus(); try { el.setSelectionRange(keep[2], keep[2]); } catch { /* egal */ } }
}

async function send() {
  if (busy) return;
  busy = true; let ok = 0; const ids = [], to = target?.id;
  for (const it of items.filter((x) => !x.failed)) {
    if (!items.includes(it)) continue;
    it.sending = true; draw();
    try {
      const r = await it.ready;
      update(it, "Wird hochgeladen", 0);
      const cover = await upload("cover", it.cover ?? await art.blob(it.art), "jpg");
      const path = await upload("audio", r.blob, r.ext, (p) => update(it, "Wird hochgeladen, " + Math.round(p * 100) + " %", p));
      const made = await call("song_create", { title: it.title, artist: it.artist, notes: it.notes, cover, path, size: r.blob.size, duration: r.duration, peaks: r.peaks, tone: r.tone, bpm: r.bpm, loud: r.loud });
      ids.push(made.id); items = items.filter((x) => x !== it); ok++;
    } catch (e) { it.status = e.message; it.p = 0; }
    it.sending = false; draw();
  }
  busy = false; draw();
  if (ok) { toast(ok === 1 ? "Song hochgeladen." : ok + " Songs hochgeladen."); if (!items.length) target = null; await done(!items.length, ids, to); }
}
