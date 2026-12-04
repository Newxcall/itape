// Updates: Eine neue Version wird nur bereitgelegt. Benutzt wird sie erst, wenn man auf „Updaten“ drückt.
export const state = { now: "", next: "" }; // benutzte und neueste geladene Version
let reg = null;

async function read() {
  const c = await caches.open("tapes-use"), get = async (k) => (await c.match(k))?.text() ?? "";
  state.now = await get("now"); state.next = await get("next");
}
export const ready = () => state.next !== state.now;
const done = (w) => new Promise((ok) => { const f = () => /activated|redundant/.test(w.state) && ok(); w.addEventListener("statechange", f); f(); });
export async function init(changed) {
  if (!("serviceWorker" in navigator)) return;
  reg = await navigator.serviceWorker.register("sw.js");
  const look = () => read().then(changed);
  reg.addEventListener("updatefound", () => done(reg.installing).then(look));
  if (reg.installing) done(reg.installing).then(look);
  await look();
}
export const check = () => reg?.update().catch(() => {});
// Was ist neu? Steht schon in der bereitgelegten Version.
export const notes = async () => (await (await caches.open("tapes-shell-" + state.next)).match("neuigkeiten.txt"))?.text() ?? "";
export async function apply() {
  await (await caches.open("tapes-use")).put("now", new Response(state.next));
  location.reload();
}
// Vom Newcall Launcher angestoßen: suchen, laden, benutzen
export async function force() {
  reg ??= await navigator.serviceWorker.register("sw.js");
  await reg.update();
  if (reg.installing) await done(reg.installing);
  await read();
  if (ready()) await apply();
}
