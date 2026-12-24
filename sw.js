// Service Worker: sorgt dafür, dass die App auch ohne Internet startet und Cover gespeichert bleiben.
// Songs für offline speichert js/offline.js selbst (Cache "tapes-audio").
const VERSION = "2.10.0"; // muss zu VERSION.txt passen
const SHELL = "tapes-shell-" + VERSION, COVERS = "tapes-covers";
const FILES = ["./", "style.css", "nc-theme.js", "neuigkeiten.txt", "manifest.webmanifest", "icon-small.svg", "icon-192.png", "icon-180.png", "icon-512.png", "fonts/Geist-Variable.woff2",
  "js/app.js", "js/util.js", "js/config.js", "js/api.js", "js/local.js", "js/push.js", "js/offline.js", "js/player.js", "js/parts.js", "js/motion.js", "js/upload.js", "js/art.js", "js/update.js", "js/pcm.js", "js/pcm-worker.js", "js/mp3-worker.js", "js/sound-worker.js", "js/qr.js", "js/zip.js", "js/names.js", "js/bounce.js", "js/pebble.js", "js/features.js", "js/search.js", "js/party.js", "js/sync.js", "vendor/lamejs.js", ...Array.from({ length: 12 }, (_, n) => `art/${n}.jpg`)];

// Neue Versionen werden nur geladen. Welche benutzt wird, steht in "tapes-use" und ändert sich erst mit „Updaten“ (js/update.js).
self.addEventListener("install", (e) => e.waitUntil((async () => {
  const c = await caches.open(SHELL);
  await Promise.all(FILES.map(async (f) => {
    const r = await fetch(f + "?v=" + VERSION, { cache: "reload" }); // mit Version, damit nie eine alte Datei aus einem Zwischenspeicher kommt
    if (!r.ok) throw new Error(f + ": " + r.status);
    await c.put(f, r);
  }));
  // Schon jetzt als bereit melden: Das Umschalten auf den neuen Worker lässt der Browser manchmal lange warten.
  const use = await caches.open("tapes-use"); if (await use.match("now")) await use.put("next", new Response(VERSION));
  await skipWaiting();
})()));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  const use = await caches.open("tapes-use"), now = await (await use.match("now"))?.text();
  const keep = now && await caches.has("tapes-shell-" + now) ? now : VERSION;
  if (keep !== now) await use.put("now", new Response(keep));
  await use.put("next", new Response(VERSION));
  for (const k of await caches.keys()) if (k.startsWith("tapes-shell-") && k !== SHELL && k !== "tapes-shell-" + keep) await caches.delete(k);
  await clients.claim();
})()));

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (u.pathname.includes("/storage/v1/object/sign/tapes/cover/")) return e.respondWith(cover(e.request.url, u));
  if (u.origin === location.origin && u.href.startsWith(registration.scope) && !u.pathname.includes("/storage/") && !u.pathname.endsWith(".html")) e.respondWith(shell(e.request));
});

async function shell(req) {
  const now = await (await (await caches.open("tapes-use")).match("now"))?.text();
  const hit = now && await (await caches.open("tapes-shell-" + now)).match(req.mode === "navigate" ? "./" : req.url.split("?")[0]);
  return hit || fetch(req);
}

// Cover ändern sich nie (neues Bild = neuer Name), darum zuerst aus dem Speicher. Der Schlüssel läuft ab, der Name bleibt.
async function cover(url, u) {
  const cache = await caches.open(COVERS), key = u.origin + u.pathname;
  const hit = await cache.match(key);
  if (hit) return hit;
  const r = await fetch(url, { mode: "cors" });
  if (r.ok) await cache.put(key, r.clone());
  return r;
}

// ---------- Mitteilungen ----------
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* leer */ }
  e.waitUntil(registration.showNotification(d.title ?? "iTape", { body: d.body, icon: "icon-192.png", tag: d.tag, data: d.url ?? "#/" }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL(e.notification.data, registration.scope).href, open = (await clients.matchAll({ type: "window" })).find((c) => !c.url.includes("#s="));
    if (open) { await open.focus(); return open.navigate(url).catch(() => clients.openWindow(url)); }
    return clients.openWindow(url);
  })());
});
