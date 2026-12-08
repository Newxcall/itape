// Verbindung zum Server: Anmeldung, Anfragen, Hochladen mit Fortschritt.
import { SUPABASE_URL as URL_, SUPABASE_KEY as KEY, LICENSE_URL } from "./config.js";
import * as local from "./local.js";
import { store } from "./util.js";

export const configured = !!URL_;
export const full = (u) => !u ? null : u.startsWith("blob:") ? u : URL_ + u; // blob: = liegt nur auf diesem Gerät

let session = store.get("session"); // { access, refresh, until, email }
let refreshing = null;
export const loggedIn = () => !!session;
export const email = () => session?.email ?? "";

async function token(grant, body) {
  let r;
  try {
    r = await fetch(`${URL_}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw Object.assign(new Error("Keine Verbindung zum Internet."), { offline: true }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 429 || r.status >= 500) throw new Error("Der Anmeldedienst ist gerade nicht erreichbar. Bitte gleich noch einmal versuchen.");
    throw Object.assign(new Error("E-Mail oder Passwort stimmt nicht."), { denied: true });
  }
  keep(d);
}
function keep(d) {
  session = { access: d.access_token, refresh: d.refresh_token, until: Date.now() + d.expires_in * 1000, email: d.user?.email ?? session?.email };
  store.set("session", session);
}
export const login = (mail, password) => token("password", { email: mail, password });
export async function signup(mail, password) {
  let r;
  try { r = await fetch(URL_ + "/auth/v1/signup", { method: "POST", headers: { apikey: KEY, "Content-Type": "application/json" }, body: JSON.stringify({ email: mail, password }) }); }
  catch { throw new Error("Keine Verbindung zum Internet."); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error({ signup_disabled: "Neue Konten sind gerade nicht möglich.", user_already_exists: "Mit dieser E-Mail gibt es schon ein Konto. Melde dich an.", email_exists: "Mit dieser E-Mail gibt es schon ein Konto. Melde dich an.",
    weak_password: "Nimm ein längeres Passwort.", email_address_invalid: "Die E-Mail-Adresse sieht nicht richtig aus." }[d.error_code] ?? (r.status === 429 ? "Gerade melden sich sehr viele an. Bitte versuch es später noch einmal." : "Das Konto ließ sich nicht anlegen."));
  if (!d.access_token) throw new Error("Fast fertig: Bestätige den Link in der E-Mail, die wir dir geschickt haben, und melde dich dann an.");
  keep(d);
}
// Bezahlseite (Stripe) für das Abo
export async function checkout() {
  let r;
  try { r = await fetch(LICENSE_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "checkout", product: "itape" }) }); }
  catch { throw new Error("Keine Verbindung zum Internet."); }
  const d = await r.json().catch(() => ({}));
  if (!d.url || !d.id) throw new Error(d.error ?? "Die Bezahlseite ist gerade nicht erreichbar.");
  return d;
}
export function logout() {
  if (session) fetch(URL_ + "/auth/v1/logout?scope=local", { method: "POST", headers: { apikey: KEY, Authorization: "Bearer " + session.access } }).catch(() => {});
  session = null; store.del("session");
}
async function fresh() {
  if (session.until - Date.now() > 60000) return;
  // Ein anderer Tab könnte schon erneuert haben
  const other = store.get("session");
  if (other && other.until > session.until) { session = other; if (session.until - Date.now() > 60000) return; }
  refreshing ??= token("refresh_token", { refresh_token: session.refresh }).finally(() => { refreshing = null; });
  try { await refreshing; } catch (e) { if (e.denied) { session = null; store.del("session"); dispatchEvent(new Event("tapes-logout")); throw new Error("Bitte neu anmelden."); } throw e; }
}

export async function call(action, body = {}, open = false) {
  const headers = { apikey: KEY, "Content-Type": "application/json" };
  if (!open) {
    if (!session) return local.call(action, body);
    await fresh();
    headers.Authorization = "Bearer " + session.access;
  }
  let r;
  const data = JSON.stringify({ action, ...body });
  // keepalive: kleine Meldungen (z. B. Hörkurve) kommen auch an, wenn die Seite gerade geschlossen wird
  try { r = await fetch(URL_ + "/functions/v1/tapes", { method: "POST", headers, body: data, keepalive: data.length < 60000 }); }
  catch { throw Object.assign(new Error("Keine Verbindung zum Internet."), { offline: true }); }
  const d = await r.json().catch(() => ({ error: "Der Server antwortet gerade nicht richtig." }));
  if (!r.ok) throw Object.assign(new Error(d.error ?? "Das hat nicht geklappt."), { status: r.status, ...d });
  return d;
}

// Datei hochladen, gibt den Speicherpfad zurück
export async function upload(kind, blob, ext, onProgress = () => {}, extra = {}) {
  if (!session) return local.upload(kind, blob, ext);
  const { path, url } = await call("upload_start", { kind, ext, size: blob.size, ...extra });
  await new Promise((ok, no) => {
    const x = new XMLHttpRequest();
    x.open("PUT", URL_ + url);
    x.setRequestHeader("apikey", KEY);
    x.setRequestHeader("Content-Type", { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", flac: "audio/flac", ogg: "audio/ogg", aac: "audio/aac", jpg: "image/jpeg" }[ext]);
    x.setRequestHeader("Cache-Control", "max-age=31536000");
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => x.status < 300 ? ok() : no(new Error("Hochladen fehlgeschlagen (" + x.status + ")."));
    x.onerror = () => no(new Error("Verbindung beim Hochladen abgebrochen."));
    x.send(blob);
  });
  return path;
}
