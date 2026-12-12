// Gleichzeitig abspielen: Die Uhr dieses Geräts wird mit der des Servers abgeglichen, daraus ergibt sich zu jeder Zeit die richtige Stelle im Song.
// Weicht die Wiedergabe ab, läuft sie ein paar Sekunden minimal schneller oder langsamer (kaum hörbar). Nur bei großen Abweichungen springt sie.
import { full, call } from "./api.js";
import * as P from "./player.js";
import { store } from "./util.js";

// ---------- Uhr ----------
let offset = null, rtt = Infinity, clocked = 0;
export const serverNow = () => performance.now() + (offset ?? Date.now() - performance.now());
/** Mehrmals fragen, die schnellste Antwort ist die genaueste (Hin- und Rückweg sind dann am ehesten gleich lang). */
export async function clock(n = 6) {
  let best = null;
  for (let i = 0; i < n; i++) {
    const a = performance.now();
    try { const d = await call("time", {}, true), b = performance.now(); if (!best || b - a < best.rtt) best = { rtt: b - a, offset: d.now + (b - a) / 2 - b }; } catch { /* nächster Versuch */ }
  }
  if (!best) return;
  // Eine deutlich ungenauere Messung ersetzt eine gute nur, wenn die alt ist oder das Gerät geschlafen hat
  const slept = offset !== null && Math.abs(best.offset - offset) > best.rtt + 50;
  if (offset === null || slept || best.rtt < rtt * 1.3 || performance.now() - clocked > 600000) { offset = best.offset; rtt = best.rtt; clocked = performance.now(); }
}

// ---------- Ton ----------
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=";
const el = new Audio(); el.id = "party-audio"; el.preload = "auto"; el.preservesPitch = true;
document.body.append(el);
let want = null; // { k, url, dur, loud, playing, pos, at, next } oder null = kein Ton
let key = "", blob = null, ready = null, loadingNext = "", timer = 0, startT = 0, seekLag = 0.08, lastSeek = 0, jumped = false, begun = 0, mine = false, tries = 0, blocked = () => {}, over = () => {};
export let tune = store.get("party.tune", 0); // Feinabstimmung in Millisekunden, z. B. für Bluetooth-Lautsprecher
export function setTune(v) { tune = Math.max(-1000, Math.min(1000, v)); store.set("party.tune", tune); }
const target = () => want.pos + (serverNow() - want.at + tune) / 1000;

/** Muss direkt in einem Tippen passieren: Danach darf dieses Element auch von selbst Songs starten. */
export function unlock() { el.src = SILENCE; key = ""; el.play().then(() => { if (!key) pauseMine(); }, () => {}); }
export const onBlocked = (fn) => { blocked = fn; };
/** Song am Ende: gleich den nächsten holen, im Hintergrund laufen Zeitgeber nur ungenau */
export const onEnded = (fn) => { over = fn; };
el.addEventListener("ended", () => { if (key && want) { over(); setTimeout(over, 120); } });

function pauseMine() { if (!el.paused) { mine = true; el.pause(); } }
el.addEventListener("pause", () => {
  if (mine || el.ended || !want?.playing || !key) { mine = false; return; }
  stop(); blocked(); // ein Anruf, andere Musik oder ausgesteckte Kopfhörer haben angehalten
});
el.addEventListener("seeked", () => { lastSeek = performance.now(); });
el.addEventListener("error", () => { if (key && want && tries++ < 4) setTimeout(() => { if (want) { key = ""; tick(); } }, 1500); });

export function set(w) { want = w; if (!timer) timer = setInterval(tick, 200); tick(); }
export function stop() {
  want = null; clearInterval(timer); timer = 0; clearTimeout(startT); startT = 0; key = ""; loadingNext = "";
  pauseMine(); el.removeAttribute("src"); el.load();
  for (const b of [blob, ready?.url]) if (b) URL.revokeObjectURL(b);
  blob = ready = null;
}
function volume() { const g = P.settings.norm && want.loud !== undefined ? Math.min(1, 10 ** ((-14 - want.loud) / 20)) : 1; if (P.canMix) el.volume = Math.max(0, Math.min(1, P.volume() * g)); }
// Der nächste Song liegt schon auf dem Gerät, bevor er dran ist
async function prepare() {
  const n = want?.next;
  if (!n?.url || ready?.k === n.k || loadingNext === n.k || el.readyState < 3) return;
  loadingNext = n.k;
  try {
    const r = await fetch(full(n.url)); if (!r.ok) throw new Error();
    const b = await r.blob();
    if (loadingNext !== n.k || !want) return;
    if (ready) URL.revokeObjectURL(ready.url);
    ready = { k: n.k, url: URL.createObjectURL(b) };
  } catch { setTimeout(() => { if (loadingNext === n.k) loadingNext = ""; }, 5000); }
}
function load() {
  const old = blob;
  key = want.k; blob = null; lastSeek = 0; jumped = false;
  if (ready?.k === key) { blob = ready.url; ready = null; el.src = blob; } else el.src = full(want.url);
  loadingNext = ""; el.playbackRate = 1;
  if (old) URL.revokeObjectURL(old);
}
function go() {
  startT = 0;
  if (!want?.playing || !el.paused || key !== want.k) return;
  const at = Math.max(0, target());
  if (want.dur && at > want.dur - 0.1) return;
  if (Math.abs(el.currentTime - at) > 0.05) { el.currentTime = at; lastSeek = performance.now(); }
  begun = performance.now();
  el.play().then(() => { tries = 0; }, (e) => { if (e.name === "NotAllowedError") { stop(); blocked(); } });
}
export function tick() {
  if (!want) return;
  if (!want.k) { clearTimeout(startT); startT = 0; pauseMine(); return; } // Warteschlange ist leer
  if (key !== want.k) { if (!want.url && ready?.k !== want.k) return pauseMine(); load(); } // ohne Adresse: die kommt gleich vom Server
  volume();
  if (!want.playing) { clearTimeout(startT); startT = 0; pauseMine(); if (el.readyState > 0 && Math.abs(el.currentTime - want.pos) > 0.1) el.currentTime = want.pos; return; }
  prepare();
  const t = target(), wait = (want.pos - t) * 1000;
  if (wait > 0) { // Start steht noch bevor: an die Stelle gehen und auf die Millisekunde warten
    pauseMine();
    if (el.readyState > 0 && Math.abs(el.currentTime - want.pos) > 0.02) el.currentTime = want.pos;
    if (wait < 450) { clearTimeout(startT); startT = setTimeout(go, wait); }
    return;
  }
  if (el.paused) { if (!startT && !el.ended) go(); return; }
  if (el.seeking || el.readyState < 3 || performance.now() - lastSeek < 500) return;
  const d = el.currentTime - t;
  // Springen dauert je nach Gerät unterschiedlich lange. Das lernt die App aus jedem eigenen Sprung.
  if (jumped) { jumped = false; seekLag = Math.max(0, Math.min(1.5, seekLag - d * 0.7)); }
  // Gleich nach dem Start fällt ein kleiner Sprung nicht auf, später wäre er zu hören
  if (Math.abs(d) > (performance.now() - begun < 3000 ? 0.05 : 0.3)) {
    el.currentTime = Math.max(0, t + seekLag); lastSeek = performance.now(); jumped = true; el.playbackRate = 1;
  } else el.playbackRate = Math.abs(d) < 0.008 ? 1 : 1 - Math.max(-0.05, Math.min(0.05, d * 0.5));
}
/** Abweichung in Sekunden, für Tests */
export const drift = () => want?.playing && !el.paused ? el.currentTime - target() : null;
