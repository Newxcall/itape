// Updates: Eine neue Version wird nur bereitgelegt. Benutzt wird sie erst, wenn man auf „Updaten“ drückt.
export const state = { now: "", next: "", web: "" }; // benutzte, neueste geladene und neueste veröffentlichte Version
let reg = null;

async function read() {
  const c = await caches.open("tapes-use"), get = async (k) => (await c.match(k))?.text() ?? "";
  state.now = await get("now"); state.next = await get("next");
}
export const ready = () => state.next !== state.now;
const newer = (a, b) => { const x = a.split(".").map(Number), y = b.split(".").map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
// Neuere Version, falls diese hier veraltet ist. Auch dann, wenn das Laden im Hintergrund nicht geklappt hat.
export const outdated = () => { const top = newer(state.web, state.next) ? state.web : state.next; return state.now && newer(top, state.now) ? top : ""; };
const done = (w) => new Promise((ok) => { const f = () => /activated|redundant/.test(w.state) && ok(); w.addEventListener("statechange", f); f(); });
export async function init(changed) {
  if (!("serviceWorker" in navigator)) return;
  reg = await navigator.serviceWorker.register("sw.js");
  const look = () => read().then(changed);
  reg.addEventListener("updatefound", () => done(reg.installing).then(look));
  if (reg.installing) done(reg.installing).then(look);
  await look();
  tell = changed;
  await check();
  setInterval(() => { if (!document.hidden) check(); }, 30 * 60000);
}
let tell = () => {}, asked = 0;
export async function check() {
  if (!reg || Date.now() - asked < 60000) return;
  asked = Date.now();
  reg.update().catch(() => {});
  try {
    const r = await fetch("sw.js?x=" + Date.now(), { cache: "no-store" }), v = r.ok && (await r.text()).match(/VERSION = "([\d.]+)"/)?.[1];
    if (v && v !== state.web) { state.web = v; tell(); }
  } catch { /* ohne Internet */ }
}
// Was ist neu? Steht schon in der bereitgelegten Version.
export const notes = async () => (await (await caches.open("tapes-shell-" + state.next)).match("neuigkeiten.txt"))?.text() ?? "";
export async function apply() {
  await (await caches.open("tapes-use")).put("now", new Response(state.next));
  location.reload();
}
// Vom Newcall Launcher oder vom Hinweis „veraltet“ angestoßen: suchen, laden, benutzen. false = es war nichts Neues zu holen
export async function force() {
  reg ??= await navigator.serviceWorker.register("sw.js");
  await reg.update();
  // Die neue Version kann noch laden oder gerade erst bereitgelegt werden. Darum nachsehen, bis sie da ist (höchstens 2 Minuten).
  const busy = () => reg.installing || reg.waiting || reg.active?.state === "activating", start = Date.now();
  for (let quiet = 0; quiet < 10 && Date.now() - start < 120000; quiet = busy() ? 0 : quiet + 1) {
    await read();
    if (ready()) break;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  if (!ready()) return false;
  await apply();
  return true;
}
