// Abspielen: Warteschlange, Sperrbildschirm-Steuerung, Offline-Dateien. Kennt keine Oberfläche.
import { full } from "./api.js";
import * as art from "./art.js";
import * as offline from "./offline.js";
import { toast, store } from "./util.js";

const audio = document.getElementById("audio");
// Einträge der Warteschlange: { song, version } (nur Kennungen – Titel und Adressen kommen immer frisch aus der Bibliothek)
export const state = { queue: [], index: -1, playing: false };
let lookup = () => null, refresh = async () => {}, notify = () => {}, tick = () => {};
let heard = 0, lastAt = 0, listened = () => {}; // gehörte Sekunden des laufenden Songs
let timer = 0, timerAt = 0, endOfSong = false; // Schlaf-Timer
let loadNo = 0, blobUrl = null, prepared = null, retried = false, wantSeek = 0;

export function setup(o) { ({ lookup, refresh, notify, tick, listened } = o); }
// Findet Song und Version; ohne feste Version gilt immer die aktuelle.
export function resolve(item) {
  const song = item && lookup(item.song);
  if (!song) return null;
  const version = song.versions.find((v) => v.id === (item.version ?? song.current)) ?? song.versions.find((v) => v.id === song.current) ?? song.versions[0];
  return version ? { song, version } : null;
}
export const now = () => resolve(state.queue[state.index]);
export const position = () => wantSeek || audio.currentTime || 0;
export const duration = () => now()?.version.duration || (Number.isFinite(audio.duration) ? audio.duration : 0);

function setSrc(src, at, isBlob) {
  const old = blobUrl;
  blobUrl = isBlob ? src : null;
  wantSeek = at;
  audio.src = src;
  if (old && old !== src) URL.revokeObjectURL(old);
  audio.play().catch((e) => { if (e.name === "NotAllowedError") { state.playing = false; notify(); } });
}

// Startet den Eintrag. Läuft ohne Warten durch, wenn möglich – sonst stoppt das iPhone im Hintergrund beim Songwechsel.
async function load(at = 0) {
  const no = ++loadNo, t = now();
  if (!t) return stop();
  state.playing = true; retried = false; heard = 0;
  const id = t.version.id;
  if (prepared?.id === id) { const p = prepared; prepared = null; setSrc(p.url, at, true); }
  else if (offline.saved.has(id)) {
    const blob = await offline.get(id).catch(() => null);
    if (no !== loadNo) return;
    if (blob) setSrc(URL.createObjectURL(blob), at, true); else setSrc(full(t.version.url), at, false);
  } else if (!t.version.url || !navigator.onLine) {
    state.playing = false; audio.pause(); toast("Kein Internet. Dieser Song ist nicht auf dem Gerät gespeichert.");
  } else setSrc(full(t.version.url), at, false);
  session(t); notify(); prepareNext();
}
// Der nächste Offline-Song wird schon bereitgelegt.
async function prepareNext() {
  const t = resolve(state.queue[state.index + 1]), id = t?.version.id;
  if (prepared?.id === id) return;
  if (prepared) { URL.revokeObjectURL(prepared.url); prepared = null; }
  if (!id || !offline.saved.has(id)) return;
  const blob = await offline.get(id).catch(() => null);
  if (blob && resolve(state.queue[state.index + 1])?.version.id === id && !prepared) prepared = { id, url: URL.createObjectURL(blob) };
}

export function play(queue, index = 0, at = 0) { state.queue = queue; state.index = index; load(at); }
export function jump(i) { state.index = i; load(); }
export function toggle() {
  if (!now()) return;
  if (!audio.paused) return audio.pause();
  if (!audio.src || audio.error) return load(position());
  audio.play().catch(() => load(position()));
}
export function next() { if (state.index < state.queue.length - 1) { state.index++; load(); } }
export function prev() { if (audio.currentTime > 4 || state.index <= 0) seek(0); else { state.index--; load(); } }
export function seek(sec) {
  if (audio.readyState > 0) { wantSeek = 0; audio.currentTime = Math.min(sec, audio.duration || sec); } else wantSeek = sec;
  tick(); posState();
}
export function addNext(item) { if (state.index < 0) return play([item]); state.queue.splice(state.index + 1, 0, item); prepareNext(); notify(); }
export function removeAt(i) { if (i === state.index) return; state.queue.splice(i, 1); if (i < state.index) state.index--; prepareNext(); notify(); }
export function stop() {
  loadNo++; audio.pause(); audio.removeAttribute("src"); audio.load();
  state.queue = []; state.index = -1; state.playing = false; wantSeek = 0;
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  notify();
}
// Nach Änderungen an der Bibliothek: gelöschte Songs aus der Warteschlange nehmen.
export function cleanQueue() {
  if (state.index < 0) return;
  if (!now()) return stop();
  const cur = state.queue[state.index];
  state.queue = state.queue.filter((i) => resolve(i)); state.index = state.queue.indexOf(cur);
  session(now()); prepareNext();
}
// Schlaf-Timer: nach Minuten oder am Ende des laufenden Songs anhalten (0 = aus)
export function sleep(min) {
  clearTimeout(timer); timer = 0; timerAt = 0; endOfSong = min === "end";
  if (min > 0) { timerAt = Date.now() + min * 60000; timer = setTimeout(() => { timer = 0; timerAt = 0; audio.pause(); notify(); }, min * 60000); }
  notify();
}
export const sleeping = () => endOfSong ? "end" : timerAt ? Math.max(1, Math.ceil((timerAt - Date.now()) / 60000)) : 0;
export const volume = (v) => { if (v !== undefined) { audio.volume = v; store.set("volume", v); } return audio.volume; };
audio.volume = store.get("volume", 1);

// ---------- Sperrbildschirm, Kopfhörer, Medientasten ----------
const ms = navigator.mediaSession;
function session({ song, version }) {
  if (!ms) return;
  const artwork = song.coverUrl ? [{ src: full(song.coverUrl), sizes: "640x640", type: "image/jpeg" }] : [{ src: art.url(art.of(song.id)), sizes: "640x640", type: "image/jpeg" }];
  ms.metadata = new MediaMetadata({ title: song.title, artist: song.artist || "iTape", album: song.versions.length > 1 ? version.label : "", artwork });
}
function posState() {
  const d = audio.duration;
  if (ms?.setPositionState && Number.isFinite(d) && d > 0) try { ms.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: 1 }); } catch { /* egal */ }
}
if (ms) for (const [name, fn] of Object.entries({ play: () => audio.paused && toggle(), pause: () => audio.pause(), previoustrack: prev, nexttrack: next, seekto: (e) => seek(e.seekTime) })) {
  try { ms.setActionHandler(name, fn); } catch { /* kennt dieser Browser nicht */ }
}

audio.addEventListener("loadedmetadata", () => { if (wantSeek) { audio.currentTime = wantSeek; wantSeek = 0; } posState(); tick(); });
audio.addEventListener("timeupdate", () => {
  const step = audio.currentTime - lastAt, t = now(); lastAt = audio.currentTime;
  if (t && heard >= 0 && step > 0 && step < 3) {
    heard += step;
    if (heard >= Math.min(8, (duration() || 16) / 2)) { heard = -1; listened(t); }
  }
  tick();
});
audio.addEventListener("seeked", () => { posState(); tick(); });
audio.addEventListener("playing", () => { retried = false; state.playing = true; if (ms) ms.playbackState = "playing"; posState(); notify(); });
audio.addEventListener("pause", () => { if (audio.ended || audio.error) return; state.playing = false; if (ms) ms.playbackState = "paused"; notify(); });
audio.addEventListener("ended", () => {
  heard = 0;
  if (endOfSong) { endOfSong = false; state.playing = false; if (ms) ms.playbackState = "paused"; return notify(); }
  if (state.index < state.queue.length - 1) return next();
  state.playing = false; if (ms) ms.playbackState = "paused"; notify();
});
// Meist ist nur die Adresse abgelaufen: einmal neu holen und an derselben Stelle weiterspielen.
audio.addEventListener("error", async () => {
  if (!audio.getAttribute("src") || state.index < 0 || !state.playing) return; // pausiert: beim nächsten Abspielen wird neu geladen
  const at = position(), no = loadNo;
  if (!retried && navigator.onLine) {
    retried = true;
    await refresh().catch(() => {});
    const t = now();
    if (no !== loadNo || !t?.version.url) return;
    if (state.playing) return setSrc(full(t.version.url), at, false);
  }
  state.playing = false; notify(); toast("Dieser Song lässt sich gerade nicht abspielen.");
});
