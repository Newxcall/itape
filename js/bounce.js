// Bounce-Ordner (nur im PC-Programm iTape.exe): Was du in einen Ordner exportierst, landet von selbst in iTape.
// Gibt es den Song schon („Regen v3.wav“ → „Regen“), wird es eine neue Version, sonst ein neuer Song.
// Das Programm beobachtet den Ordner und reicht jede fertige Datei hierher; hochgeladen wird wie sonst auch.
import { call, upload } from "./api.js";
import { store, toast } from "./util.js";
import { prepare } from "./upload.js";
import * as art from "./art.js";
import { matchSong, newTitle, versionLabel } from "./names.js";

const host = window.chrome?.webview;
export const available = !!host;
export const state = { dir: null, busy: 0, log: store.get("bounce.log", []) };
export const makeNew = () => store.get("bounce.new", true);
export const setMakeNew = (on) => store.set("bounce.new", !!on);

let deps = null, hello = false, chain = Promise.resolve();
const send = (o) => host?.postMessage(o);

/** Einmal beim Start: wie die App an Songs kommt und wie sie neu zeichnet. */
export function setup(d) {
  if (!host) return;
  deps = d;
  host.addEventListener("message", (e) => {
    const m = e.data;
    if (m && typeof m === "object" && "bounceDir" in m) { state.dir = m.bounceDir || null; deps.changed(); }
    if (m?.bounce) { state.busy++; deps.changed(); chain = chain.then(() => take(m.bounce)).finally(() => { state.busy--; deps.changed(); }); }
  });
}
/** Angemeldet und Bibliothek geladen: ab jetzt darf das Programm Dateien schicken. */
export function ready() { if (host && !hello) { hello = true; send({ do: "bounce-hello" }); } }
export const pick = () => send({ do: "bounce-pick" });
export const off = () => send({ do: "bounce-off" });

async function take(m) {
  const done = (ok, text) => {
    send({ do: "bounce-done", id: m.id });
    state.log = [{ at: Date.now(), name: m.name, ok, text }, ...state.log].slice(0, 8); store.set("bounce.log", state.log);
    if (text) toast(text);
  };
  try {
    const res = await fetch(new URL("bounce-file?id=" + m.id, document.baseURI), { method: "POST", cache: "no-store" });
    if (!res.ok) throw new Error("Die Datei ist nicht mehr da.");
    const file = new File([await res.blob()], m.name), lib = deps.lib(), s = matchSong(m.name, lib.songs);
    if (!s && !makeNew()) return done(true, "");
    const r = await prepare(file);
    if (s) {
      const label = versionLabel(m.name, s.versions.length, s.title);
      const path = await upload("audio", r.blob, r.ext, () => {}, { version: true });
      await call("version_add", { song: s.id, label, path, size: r.blob.size, duration: r.duration, peaks: r.peaks, tone: r.tone, bpm: r.bpm, loud: r.loud });
      await deps.reload();
      done(true, `„${s.title}“: neue Version „${label}“ ist da.`);
    } else {
      const title = newTitle(m.name), cover = await upload("cover", await art.blob(art.random(art.COUNT)), "jpg");
      const path = await upload("audio", r.blob, r.ext, () => {});
      await call("song_create", { title, artist: store.get("artist", lib.profile?.name ?? ""), notes: "", cover, path, size: r.blob.size, duration: r.duration, peaks: r.peaks, tone: r.tone, bpm: r.bpm, loud: r.loud });
      await deps.reload();
      done(true, `Neuer Song „${title}“ ist da.`);
    }
  } catch (e) { done(false, `„${m.name}“ ging nicht: ${e.message}`); }
}
