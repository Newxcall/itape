// Dateien vorbereiten (Wellenform, MP3-Umwandlung, Cover verkleinern) und die Hochladen-Seite.
import { call, upload } from "./api.js";
import { $, html, icon, store, toast, mb } from "./util.js";

const MAX = 50 * 1024 * 1024;
export const ACCEPT = ".mp3,.wav,.m4a,.flac,audio/mpeg,audio/wav,audio/mp4,audio/flac";
const extOf = (f) => f.name.split(".").pop().toLowerCase();
export const isAudio = (f) => ["mp3", "wav", "m4a", "flac"].includes(extOf(f));

// 48- und 96-kHz-Dateien bleiben bei 48 kHz, alles andere wird 44,1 kHz (mehr kann MP3 nicht).
async function sampleRate(file, ext) {
  const d = new DataView(await file.slice(0, 64).arrayBuffer());
  let r = 44100;
  if (ext === "wav" && d.byteLength > 28) r = d.getUint32(24, true);
  if (ext === "flac" && d.byteLength > 22) r = (d.getUint32(18) >>> 12);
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

const toMp3 = (buf, onProgress) => new Promise((ok, no) => {
  const w = new Worker(new URL("mp3-worker.js", import.meta.url));
  w.onerror = (e) => { w.terminate(); no(new Error("Umwandeln fehlgeschlagen. " + (e.message ?? ""))); };
  w.onmessage = ({ data }) => { if (data.blob) { w.terminate(); ok(data.blob); } else onProgress(data.progress); };
  const left = buf.getChannelData(0).slice(), right = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : null;
  w.postMessage({ left, right, rate: buf.sampleRate }, right ? [left.buffer, right.buffer] : [left.buffer]);
});

let chain = Promise.resolve(); // nacheinander, sonst wird bei vielen großen WAVs der Arbeitsspeicher knapp
export const prepare = (file, onProgress = () => {}) => (chain = chain.catch(() => {}).then(() => prepareNow(file, onProgress)));
async function prepareNow(file, onProgress) {
  const ext = extOf(file), convert = ext === "wav" || ext === "flac" || file.size > MAX;
  let buf;
  try { buf = await new OfflineAudioContext(2, 1, await sampleRate(file, ext)).decodeAudioData(await file.arrayBuffer()); }
  catch {
    if (convert) throw new Error("Diese Datei kann der Browser nicht lesen.");
    return { blob: file, ext, duration: 0, peaks: [] }; // z. B. M4A in Apple Lossless: abspielbar, nur ohne Wellenform
  }
  const info = { duration: buf.duration, peaks: peaksOf(buf) };
  if (!convert) return { blob: file, ext, ...info };
  const blob = await toMp3(buf, onProgress);
  if (blob.size > MAX) throw new Error("Der Song ist zu lang (mehr als etwa 20 Minuten).");
  return { blob, ext: "mp3", ...info };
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
let target = null; // Playlist, in die neue Songs gleich mit hineinkommen
export const into = (p) => { target = p && { id: p.id, title: p.title }; };
let items = [], busy = false, seq = 0, done = async () => {};
export const onDone = (f) => { done = f; };
addEventListener("beforeunload", (e) => { if (items.length) e.preventDefault(); });

export function addFiles(files) {
  const list = [...files], image = list.find((f) => f.type.startsWith("image/")), audio = list.filter(isAudio);
  for (const file of audio) {
    const it = { n: ++seq, file, title: file.name.replace(/\.[^.]+$/, "").replace(/_/g, " "), artist: store.get("artist", "Newcall"), notes: "", cover: null, status: "Wird vorbereitet", p: 0 };
    items.push(it);
    it.ready = prepare(file, (p) => update(it, "Wird in MP3 umgewandelt", p));
    it.ready.then((r) => { if (!it.sending) update(it, "Bereit, " + mb(r.blob.size), 0); }, (e) => { it.failed = true; update(it, e.message, 0); });
  }
  if (image) for (const it of items) if (!it.cover) setCover(it, image, true);
  if (!image && audio.length < list.length) toast("Nur MP3, WAV, M4A und FLAC werden erkannt.");
  draw();
}
const setCover = async (it, file, quiet) => {
  try { it.cover = await coverJpg(file); it.coverUrl = URL.createObjectURL(it.cover); draw(); } catch (e) { if (!quiet) toast(e.message); }
};
function update(it, status, p) {
  it.status = status; it.p = p;
  const el = $(`#up${it.n}`);
  if (el) { $(".st", el).textContent = status; $(".prog", el).style.setProperty("--p", p * 100 + "%"); }
}

export function view(room = "") {
  return html`<div class="head"><div><h1>Hochladen</h1>${target ? html`<p class="sub">In die Playlist „${target.title}“</p>` : ""}${room}</div></div>
    <div class="drop"><h2>${matchMedia("(hover: hover)").matches ? "Songs hierher ziehen" : "Songs auswählen"}</h2><p class="muted">MP3, WAV, M4A oder FLAC, auch mehrere auf einmal. WAV und FLAC werden in MP3 mit 320 kbit/s umgewandelt.</p>
      <label class="btn btn-ghost"><input class="sr" type="file" id="pick" multiple accept="${ACCEPT}">Dateien auswählen</label></div>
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
      <label class="pic"><input class="sr" type="file" accept="image/*" ${it.sending ? "disabled" : ""}><span class="cover">${it.coverUrl ? html`<img src="${it.coverUrl}" alt="">` : ""}</span>${it.cover ? "Ändern" : "Cover wählen"}</label>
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
      const cover = it.cover ? await upload("cover", it.cover, "jpg") : null;
      const path = await upload("audio", r.blob, r.ext, (p) => update(it, "Wird hochgeladen, " + Math.round(p * 100) + " %", p));
      const made = await call("song_create", { title: it.title, artist: it.artist, notes: it.notes, cover, path, size: r.blob.size, duration: r.duration, peaks: r.peaks });
      ids.push(made.id); items = items.filter((x) => x !== it); ok++;
    } catch (e) { it.status = e.message; it.p = 0; }
    it.sending = false; draw();
  }
  busy = false; draw();
  if (ok) { toast(ok === 1 ? "Song hochgeladen." : ok + " Songs hochgeladen."); if (!items.length) target = null; await done(!items.length, ids, to); }
}
