// Favoriten auf dem Gerät speichern, damit sie ohne Internet laufen.
const NAME = "tapes-audio";
const key = (version) => new URL("offline/" + version, document.baseURI.split("#")[0]).href;
export const saved = new Set(); // Versionen, die auf diesem Gerät liegen
let running = false, again = null;

export async function init() {
  if (!("caches" in self)) return;
  const c = await caches.open(NAME);
  for (const r of await c.keys()) saved.add(r.url.split("/").pop());
}
export async function get(version) {
  if (!saved.has(version)) return null;
  const r = await (await caches.open(NAME)).match(key(version));
  return r ? r.blob() : null;
}

// Gleicht ab: fehlende Favoriten laden, nicht mehr gebrauchte löschen. wanted = [{ id, url }]
export async function sync(wanted, changed) {
  if (!("caches" in self)) return;
  if (running) { again = wanted; return; }
  running = true;
  try {
    const c = await caches.open(NAME), keep = new Set(wanted.map((w) => w.id));
    for (const id of [...saved]) if (!keep.has(id)) { await c.delete(key(id)); saved.delete(id); changed(); }
    for (const w of wanted) {
      if (saved.has(w.id) || !w.url || !navigator.onLine) continue;
      try {
        const r = await fetch(w.url);
        if (!r.ok) continue;
        await c.put(key(w.id), new Response(await r.blob(), { headers: { "Content-Type": r.headers.get("Content-Type") ?? "audio/mpeg" } }));
        saved.add(w.id); changed();
      } catch { /* kein Netz oder Speicher voll: beim nächsten Mal wieder */ }
    }
    if (wanted.length) navigator.storage?.persist?.();
  } finally { running = false; }
  if (again) { const w = again; again = null; return sync(w, changed); }
}
export async function clear() {
  saved.clear();
  if ("caches" in self) for (const n of [NAME, "tapes-covers"]) await caches.delete(n);
}
