// Am PC: Pebble spielt gerade einen iTape-Song (zwischen Spotify-Songs). Hier steht, welcher, und iTape kann ihn steuern.
const host = window.chrome?.webview;
export let song = null; // { id, title, artist, cover, at, pos, dur, playing }
let changed = () => {};

export function setup(fn) {
  if (!host) return;
  changed = fn;
  host.addEventListener("message", (e) => { if (e.data && typeof e.data === "object" && "pebble" in e.data) { const fresh = !song && !!e.data.pebble; song = e.data.pebble; changed(fresh); } });
  host.postMessage({ do: "pebble-hello" });
}
export const send = (what) => host?.postMessage({ do: "pebble-do", what });
export const position = () => song ? Math.min(song.dur || 1e9, song.pos + (song.playing ? (Date.now() - song.at) / 1000 : 0)) : 0;
