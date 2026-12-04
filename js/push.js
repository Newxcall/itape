// Mitteilungen auf diesem Gerät ein- und ausschalten.
import { call } from "./api.js";
import { store } from "./util.js";

const able = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
// "an", "aus", "gesperrt" (im Browser verboten), "app" (iPhone: geht nur in der installierten App), "nein"
export const state = () => !able ? (/iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone ? "app" : "nein")
  : Notification.permission === "denied" ? "gesperrt" : Notification.permission === "granted" && store.get("push") ? "an" : "aus";

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function subscribe() {
  const reg = await navigator.serviceWorker.ready, { key } = await call("push_key");
  let sub = await reg.pushManager.getSubscription();
  const same = sub && (!sub.options?.applicationServerKey || String(new Uint8Array(sub.options.applicationServerKey)) === String(bytes(key)));
  if (sub && !same) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  const j = sub.toJSON();
  await call("push_on", { endpoint: j.endpoint, ...j.keys });
  store.set("push", 1);
}
export async function on() {
  if (await Notification.requestPermission() !== "granted") throw new Error("Mitteilungen sind für iTape nicht erlaubt. Du kannst das in den Einstellungen des Geräts ändern.");
  try { await subscribe(); } catch (e) { throw e.name === "AbortError" || e.name === "NotAllowedError" ? new Error("Dieser Browser kann gerade keine Mitteilungen empfangen.") : e; }
}
export async function off() {
  store.del("push");
  if (!able) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (sub) { await call("push_off", { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
}
// Beim Start: Adresse auffrischen, falls das Gerät eine neue bekommen hat
export const renew = () => { if (state() === "an") subscribe().catch(() => {}); };
