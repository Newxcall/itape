// Abspielen: Warteschlange, Zufall und Wiederholen, Tempo, A-B-Schleife, Übergänge, gleiche Lautstärke, Sperrbildschirm-Steuerung, Offline-Dateien. Kennt keine Oberfläche.
import { full } from "./api.js";
import * as art from "./art.js";
import * as offline from "./offline.js";
import { toast, store } from "./util.js";
import * as pebble from "./pebble.js";

// Zwei Abspieler: Bei einem Übergang klingt der alte Song im zweiten aus, während der neue beginnt.
const a1 = document.getElementById("audio"), a2 = a1.cloneNode();
a2.id = "audio2"; a1.after(a2);
let audio = a1, tail = null, tailBlob = null, fadeT = 0, fadeIn = 1;
// Einträge der Warteschlange: { song, version } (nur Kennungen – Titel und Adressen kommen immer frisch aus der Bibliothek)
export const state = { queue: [], index: -1, playing: false, from: "", shuffle: store.get("shuffle", false), repeat: store.get("repeat", "off") };
let order = null; // Reihenfolge vor dem Mischen
let lookup = () => null, refresh = async () => {}, notify = () => {}, tick = () => {};
let heard = 0, lastAt = 0, listened = () => {}; // gehörte Sekunden des laufenden Songs
let curve = null, report = () => {}; // Hörkurve des laufenden Durchgangs: Sekunden je Hundertstel des Songs
let timer = 0, timerAt = 0, endOfSong = false; // Schlaf-Timer
let loadNo = 0, blobUrl = null, prepared = null, retried = false, wantSeek = 0;

// ---------- Party ----------
// In einer Party gibt es nur noch eine Warteschlange für alle. Dann leitet der Player jeden Knopfdruck an party.js weiter und zeigt deren Stand.
let remote = null, mirrored = "";
export const party = () => remote;
export function setParty(r) {
  remote = r; mirrored = "";
  state.queue = []; state.index = -1; state.playing = false;
  if (!r) { tellPc(null); if (ms) ms.metadata = null; }
  notify();
}
export function mirror(queue, playing) {
  state.queue = queue; state.index = queue.length ? 0 : -1; state.playing = playing;
  const t = now(), k = t ? queue[0].k : "";
  if (k !== mirrored) { mirrored = k; if (t) session(t); else tellPc(null); }
  if (ms) ms.playbackState = playing ? "playing" : "paused";
  notify();
}
export const pulse = () => tick();

export function setup(o) { ({ lookup, refresh, notify, tick, listened } = o); report = o.report ?? report; }

// ---------- Hörkurve ----------
// Je Durchgang 100 Abschnitte: gehört (mindestens die Hälfte), mehrmals gehört (zurückgespult) oder nicht (übersprungen).
function curveAdd(pos, step) {
  const t = now(), d = audio.duration;
  if (!t || !Number.isFinite(d) || d < 5) return;
  if (curve?.key !== t.version.id) { curveSend(); curve = { key: t.version.id, t, d, sec: new Float32Array(100), session: crypto.randomUUID(), sent: "", last: 0 }; }
  for (let a = Math.max(0, pos - step), b = Math.min(pos, d); a < b;) {
    const i = Math.min(99, Math.floor((a / d) * 100)), edge = Math.min(b, ((i + 1) * d) / 100);
    if (edge <= a) break;
    curve.sec[i] += edge - a; a = edge;
  }
  curve.last = pos;
}
export function curveSend(done = false) {
  const c = curve;
  if (!c) return;
  if (done) { curve = null; c.last = c.d; }
  const len = c.d / 100, total = c.sec.reduce((x, y) => x + y, 0);
  if (total < 5) return;
  const cells = Array.from(c.sec, (s) => (s >= 1.6 * len ? 2 : s >= 0.5 * len ? 1 : 0)).join(""), end = Math.min(1, c.last / c.d), sig = cells + end.toFixed(2) + done;
  if (sig === c.sent) return;
  c.sent = sig;
  report({ song: c.t.song, version: c.t.version, session: c.session, cells, end, done });
}
addEventListener("pagehide", () => curveSend());
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") curveSend(); });
// Nur für Ereignisse des Abspielers, der gerade zählt (nicht für den, der noch ausklingt)
const on = (type, fn) => { for (const el of [a1, a2]) el.addEventListener(type, (e) => { if (e.target === audio) fn(e); }); };

// ---------- Lautstärke ----------
// Auf dem iPhone dürfen Websites die Lautstärke nicht ändern. Dort gibt es keine Übergänge und kein Angleichen.
const fixed = (() => { const t = new Audio(); t.volume = 0.5; return t.volume !== 0.5; })();
export const canMix = !fixed;
export const settings = { norm: store.get("norm", true), fade: store.get("fade", 0), rate: store.get("rate", 1) };
export function set(k, v) { settings[k] = v; store.set(k, v); applyVol(); }
const TARGET = -14; // so laut wie bei großen Musikdiensten; lautere Songs werden leiser, leisere bleiben
let userVol = store.get("volume", 1);
const gainOf = (t) => !settings.norm || t?.version.loud === undefined || t.version.loud === null ? 1 : Math.min(1, 10 ** ((TARGET - t.version.loud) / 20));
function applyVol() { if (!fixed) audio.volume = Math.max(0, Math.min(1, userVol * gainOf(now()) * fadeIn)); }
// Tempo: schneller oder langsamer, die Tonhöhe bleibt
const RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5];
export const rates = RATES;
function applyRate() { for (const el of [a1, a2]) { el.preservesPitch = true; el.defaultPlaybackRate = settings.rate; el.playbackRate = settings.rate; } posState(); }
export function setRate(r) { settings.rate = RATES.includes(r) ? r : 1; store.set("rate", settings.rate); applyRate(); notify(); }
// A-B-Schleife: eine Stelle immer wieder hören (gilt für den laufenden Song)
let loop = null, loopT = 0;
export const getLoop = () => loop && now()?.song.id === loop.song ? loop : null;
export function setLoop(a, b) {
  clearInterval(loopT); loopT = 0; loop = null;
  const t = now();
  if (t && b > a + 0.5) {
    loop = { song: t.song.id, a, b };
    loopT = setInterval(() => { if (getLoop() && audio.currentTime >= loop.b) { audio.currentTime = loop.a; tick(); } }, 40);
    if (audio.currentTime < a || audio.currentTime > b) seek(a);
  }
  notify();
}
export const volume = (v) => { if (v !== undefined) { userVol = v; store.set("volume", v); applyVol(); } return userVol; };
// Findet Song und Version; ohne feste Version gilt immer die aktuelle.
export function resolve(item) {
  const song = item && lookup(item.song);
  if (!song) return null;
  const version = song.versions.find((v) => v.id === (item.version ?? song.current)) ?? song.versions.find((v) => v.id === song.current) ?? song.versions[0];
  return version ? { song, version } : null;
}
export const now = () => resolve(state.queue[state.index]);
export const position = () => remote ? remote.position() : wantSeek || audio.currentTime || 0;
export const duration = () => now()?.version.duration || (Number.isFinite(audio.duration) ? audio.duration : 0);

function setSrc(src, at, isBlob) {
  const old = blobUrl;
  blobUrl = isBlob ? src : null;
  wantSeek = at;
  audio.src = src; applyVol(); applyRate();
  if (old && old !== src) URL.revokeObjectURL(old);
  audio.play().catch((e) => { if (e.name === "NotAllowedError") { state.playing = false; notify(); } });
}

// Startet den Eintrag. Läuft ohne Warten durch, wenn möglich – sonst stoppt das iPhone im Hintergrund beim Songwechsel.
async function load(at = 0, fading = false) {
  if (!fading) stopTail();
  const no = ++loadNo, t = now();
  if (!t) return stop();
  if (loop && loop.song !== t.song.id) setLoop();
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
  const t = resolve(state.queue[nextIndex()]), id = t?.version.id;
  if (prepared?.id === id) return;
  if (prepared) { URL.revokeObjectURL(prepared.url); prepared = null; }
  if (!id || !offline.saved.has(id)) return;
  const blob = await offline.get(id).catch(() => null);
  if (blob && resolve(state.queue[nextIndex()])?.version.id === id && !prepared) prepared = { id, url: URL.createObjectURL(blob) };
}
// Was kommt danach? Mit „Alle wiederholen“ geht es am Ende von vorn los. -1 = nichts.
function nextIndex() {
  if (state.index < state.queue.length - 1) return state.index + 1;
  return state.repeat === "all" && state.queue.length > 1 ? 0 : -1;
}

// ---------- Zufall und Wiederholen ----------
const mix = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
function mixRest() {
  order = state.queue.slice();
  const cur = state.queue[state.index];
  state.queue = [cur, ...mix(state.queue.filter((_, i) => i !== state.index))]; state.index = 0;
}
export function setShuffle(on) {
  if (remote) return remote.shuffle();
  state.shuffle = on; store.set("shuffle", on);
  if (state.index >= 0 && state.queue.length > 1) {
    if (on) mixRest();
    else if (order) {
      const cur = state.queue[state.index], o = order;
      state.queue = [...o.filter((x) => state.queue.includes(x)), ...state.queue.filter((x) => !o.includes(x))]; state.index = state.queue.indexOf(cur); order = null;
    }
  }
  prepareNext(); notify();
}
export function setRepeat(m) { state.repeat = m; store.set("repeat", m); prepareNext(); notify(); }

// ---------- Übergänge ----------
// Kurz vor dem Ende beginnt der nächste Song leise im zweiten Abspieler, der alte wird leiser.
function maybeFade() {
  const sec = settings.fade, d = audio.duration, left = d - audio.currentTime;
  if (fixed || !sec || tail || getLoop() || !state.playing || audio.paused || endOfSong || state.repeat === "one" || !(d > sec * 3) || left > sec) return;
  const i = nextIndex();
  if (i < 0 || !resolve(state.queue[i])) return;
  tail = audio; tailBlob = blobUrl; blobUrl = null;
  const start = tail.volume, len = Math.max(0.5, left) * 1000, t0 = Date.now();
  audio = audio === a1 ? a2 : a1;
  state.index = i; fadeIn = 0; load(0, true);
  fadeT = setInterval(() => {
    const p = Math.min(1, (Date.now() - t0) / len);
    if (tail) tail.volume = start * (1 - p);
    fadeIn = p; applyVol();
    if (p >= 1) stopTail();
  }, 80);
}
function stopTail() {
  clearInterval(fadeT); fadeT = 0;
  if (fadeIn !== 1) { fadeIn = 1; applyVol(); }
  if (tail) { tail.pause(); tail.removeAttribute("src"); tail.load(); tail = null; }
  if (tailBlob) { URL.revokeObjectURL(tailBlob); tailBlob = null; }
}

export function play(queue, index = 0, at = 0, keep = false) {
  if (remote) {
    const rest = state.shuffle ? mix(queue.filter((_, i) => i !== index)) : queue.slice(index + 1);
    return remote.play([queue[index], ...rest], at);
  }
  state.from = queue.from ?? ""; state.queue = queue; state.index = index; order = null;
  if (state.shuffle && queue.length > 1 && !keep) mixRest();
  load(at);
}
// Andere Version desselben Songs an derselben Stelle (zum Vergleichen)
export function switchVersion(v) {
  const it = state.queue[state.index];
  if (remote || !it || now()?.version.id === v) return;
  it.version = v; load(position());
}
export function jump(i) { if (remote) return remote.jump(i); state.index = i; load(); }
export function toggle() {
  if (remote) return remote.toggle();
  if (!now()) return;
  if (!audio.paused) return pause();
  if (!audio.src || audio.error) return load(position());
  audio.play().catch(() => load(position()));
}
export function next() { if (remote) return remote.next(); const i = nextIndex(); if (i >= 0) { state.index = i; load(); } }
function pause() { if (remote) return state.playing && remote.toggle(); stopTail(); audio.pause(); }
export function prev() { if (remote) return remote.prev(); if (audio.currentTime > 4 || state.index <= 0) seek(0); else { state.index--; load(); } }
export function seek(sec) {
  if (remote) return remote.seek(sec);
  if (audio.readyState > 0) { wantSeek = 0; audio.currentTime = Math.min(sec, audio.duration || sec); } else wantSeek = sec;
  tick(); posState();
}
export function addNext(item) { if (remote) return remote.add(item); if (state.index < 0) return play([item]); state.queue.splice(state.index + 1, 0, item); prepareNext(); notify(); }
export function removeAt(i) { if (remote) return remote.remove(i); if (i === state.index) return; state.queue.splice(i, 1); if (i < state.index) state.index--; prepareNext(); notify(); }
export function stop() {
  if (remote) return remote.stop();
  stopTail(); loadNo++; audio.pause(); audio.removeAttribute("src"); audio.load(); if (loop) setLoop();
  state.queue = []; state.index = -1; state.playing = false; wantSeek = 0;
  if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  tellPc(null);
  notify();
}
// Nach Änderungen an der Bibliothek: gelöschte Songs aus der Warteschlange nehmen.
export function cleanQueue() {
  if (remote || state.index < 0) return;
  if (!now()) return stop();
  const cur = state.queue[state.index];
  state.queue = state.queue.filter((i) => resolve(i)); state.index = state.queue.indexOf(cur);
  if (order) order = order.filter((i) => resolve(i));
  session(now()); prepareNext();
}
// Schlaf-Timer: nach Minuten oder am Ende des laufenden Songs anhalten (0 = aus)
export function sleep(min) {
  clearTimeout(timer); timer = 0; timerAt = 0; endOfSong = min === "end";
  if (min > 0) { timerAt = Date.now() + min * 60000; timer = setTimeout(() => { timer = 0; timerAt = 0; pause(); notify(); }, min * 60000); }
  notify();
}
export const sleeping = () => endOfSong ? "end" : timerAt ? Math.max(1, Math.ceil((timerAt - Date.now()) / 60000)) : 0;

// ---------- Sperrbildschirm, Kopfhörer, Medientasten ----------
const ms = navigator.mediaSession;
// Im PC-Programm iTape.exe: laufenden Song samt Songtext ans Programm melden, damit Pebble den Text anzeigen kann
const pcHost = window.chrome?.webview;
function tellPc(song) {
  if (pcHost) pcHost.postMessage({ do: "now", title: song?.title ?? "", artist: song ? song.artist || "iTape" : "", lyrics: song?.lyrics ?? "" });
}
function session({ song, version }) {
  tellPc(song);
  if (!ms) return;
  const artwork = song.coverUrl ? [{ src: full(song.coverUrl), sizes: "640x640", type: "image/jpeg" }] : [{ src: art.url(art.of(song.id)), sizes: "640x640", type: "image/jpeg" }];
  ms.metadata = new MediaMetadata({ title: song.title, artist: song.artist || "iTape", album: song.versions.length > 1 ? version.label : "", artwork });
}
function posState() {
  const d = audio.duration;
  if (ms?.setPositionState && Number.isFinite(d) && d > 0) try { ms.setPositionState({ duration: d, position: Math.min(audio.currentTime, d), playbackRate: settings.rate }); } catch { /* egal */ }
}
export function handlers() {
  if (ms) for (const [name, fn] of Object.entries({ play: () => remote ? !state.playing && remote.toggle() : audio.paused && toggle(), pause: () => pause(), previoustrack: prev, nexttrack: next, seekto: (e) => seek(e.seekTime) })) {
    try { ms.setActionHandler(name, fn); } catch { /* kennt dieser Browser nicht */ }
  }
}
handlers();

on("loadedmetadata", () => { if (wantSeek) { audio.currentTime = wantSeek; wantSeek = 0; } posState(); tick(); });
on("timeupdate", () => {
  const step = audio.currentTime - lastAt, t = now(); lastAt = audio.currentTime;
  if (t && heard >= 0 && step > 0 && step < 3) {
    heard += step;
    if (heard >= Math.min(8, (duration() || 16) / 2)) { heard = -1; listened(t); }
  }
  if (t && step > 0 && step < 3) curveAdd(audio.currentTime, step);
  maybeFade(); tick();
});
on("seeked", () => { posState(); tick(); });
on("playing", () => { if (pebble.song) pebble.send("stop"); retried = false; state.playing = true; if (ms) ms.playbackState = "playing"; posState(); notify(); });
on("pause", () => { if (audio.ended || audio.error) return; curveSend(); state.playing = false; if (ms) ms.playbackState = "paused"; notify(); });
on("ended", () => {
  heard = 0; if (curve?.key === now()?.version.id) curveSend(true);
  if (endOfSong) { endOfSong = false; state.playing = false; if (ms) ms.playbackState = "paused"; return notify(); }
  if (getLoop()) { audio.currentTime = loop.a; audio.play().catch(() => {}); return; }
  if (state.repeat === "one") { audio.currentTime = 0; audio.play().catch(() => {}); return; }
  if (nextIndex() >= 0) return next();
  state.playing = false; if (ms) ms.playbackState = "paused"; notify();
});
// Meist ist nur die Adresse abgelaufen: einmal neu holen und an derselben Stelle weiterspielen.
on("error", async () => {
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
