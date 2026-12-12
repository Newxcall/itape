// Party: ein Link oder QR-Code, alle hören gleichzeitig und füllen dieselbe Warteschlange. Den Takt macht sync.js, die Regeln der Server (party.js dort).
import * as api from "./api.js";
import * as art from "./art.js";
import * as qr from "./qr.js";
import * as P from "./player.js";
import * as pebble from "./pebble.js";
import * as S from "./sync.js";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { $, html, icon, time, store, toast, form, field, openSheet, menu } from "./util.js";

let deps = null; // { lib, copy, render }
let t = null; // { token, joined, hears, blocked, error, over, d (Stand vom Server), queue, until }
export const setup = (d) => { deps = d; };
const main = $("#main"), link = () => location.href.split("#")[0] + "#party=" + t.token;
const key = () => { let k = store.get("party.key"); if (!k) { k = crypto.randomUUID().replaceAll("-", "") + "x"; store.set("party.key", k); } return k; };
// Der festgelegte Name gilt immer. Ohne ihn: Profilname, zuletzt benutzter Name, sonst der Anmeldename.
export const name = () => deps.lib().name || deps.lib().profile?.name || store.get("name", "") || api.email().split("@")[0];
const call = (a, b = {}) => api.call(a, { token: t.token, key: key(), name: name(), ...b }, !api.loggedIn());
const pic = (s) => s.coverUrl ? api.full(s.coverUrl) : art.url(art.of(s.id));
const cover = (s) => html`<span class="cover"><img src="${pic(s)}" alt="" loading="lazy"></span>`;
const may = () => t.d.mine || t.d.control;

// ---------- Verbindung ----------
// Der Server meldet Änderungen sofort über eine offene Leitung. Fällt sie aus, fragt die App alle 2 Sekunden nach.
let ws = null, live = false, beat = 0, pollT = 0, busy = false, again = false, clockT = 0;
function connect() {
  const me = t, topic = "realtime:party-" + t.token;
  let w;
  try { w = ws = new WebSocket(SUPABASE_URL.replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(SUPABASE_KEY) + "&vsn=1.0.0"); } catch { return; }
  const send = (to, event, payload) => w.readyState === 1 && w.send(JSON.stringify({ topic: to, event, payload, ref: String(Date.now()) }));
  w.onopen = () => {
    send(topic, "phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "" }, postgres_changes: [], private: false } });
    clearInterval(beat); beat = setInterval(() => send("phoenix", "heartbeat", {}), 25000);
  };
  w.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.topic !== topic || ws !== w) return;
    if (m.event === "phx_reply" && m.payload?.status === "ok" && !live) { live = true; poll(); }
    if (m.event === "broadcast") poll();
  };
  w.onclose = () => { if (ws !== w) return; live = false; clearInterval(beat); setTimeout(() => { if (t === me && ws === w && !t.over) connect(); }, 5000); };
}
async function poll() {
  if (!t || t.over) return;
  if (busy) { again = true; return; }
  clearTimeout(pollT); busy = true; again = false;
  const me = t;
  try {
    const good = t.queue && t.until - Date.now() > 600000 && !t.stale; // Adressen laufen nach 2 Stunden ab, vorher neue holen
    const d = await call("party_state", { rev: good ? t.d.rev : 0, join: t.joined, hears: !!t.hears && !t.blocked });
    if (t !== me) return;
    if (!d.same) { t.queue = d.queue; t.until = d.until; t.stale = false; }
    t.d = d; t.error = "";
    apply();
  } catch (e) {
    if (t !== me) return;
    if (e.over) { end(); t = { token: me.token, over: true }; draw(true); return; }
    if (!t.d) { t.error = e.message; draw(); }
  } finally {
    busy = false;
    if (t && !t.over) { if (again || t !== me) poll(); else if (!document.hidden || t.hears) pollT = setTimeout(poll, live ? 9000 : 2000); }
  }
}
// Läuft ein Song ab, geht es nach der Uhr sofort weiter. Auf den Server muss dafür niemand warten.
function advance() {
  let moved = false;
  while (t.d.playing && t.queue.length) {
    const end = t.d.at + (t.queue[0].dur - t.d.pos) * 1000;
    if (S.serverNow() < end) break;
    t.queue.shift(); t.d = { ...t.d, at: end, pos: 0, playing: t.queue.length > 0 }; moved = t.stale = true;
  }
  if (moved) { clearTimeout(pollT); pollT = setTimeout(poll, 300 + Math.random() * 1200); } // nicht alle im selben Augenblick
  return moved;
}
function apply() {
  if (!t?.d) return;
  advance();
  const s = t.queue[0];
  if (t.joined && t.hears && !t.blocked) { S.set(s ? { ...s, playing: t.d.playing, pos: t.d.pos, at: t.d.at, next: t.queue[1] } : { k: "" }); lock(s); }
  draw();
}
setInterval(() => { if (!t?.d || t.over) return; if (advance()) apply(); else tick(); }, 250);
document.addEventListener("visibilitychange", () => { if (t?.d && !document.hidden) { S.clock(3); poll(); if (t.joined) wake(); } });
// Bildschirm anlassen, solange die Party offen ist (wo es geht)
let awake = null;
const wake = async () => { try { if (!awake || awake.released) awake = await navigator.wakeLock?.request("screen"); } catch { /* Akku sparen oder nicht erlaubt */ } };
// Sperrbildschirm und Kopfhörer: Pause hält nur dieses Gerät an
const ms = navigator.mediaSession;
let locked = false, lockKey = "";
function lock(s) {
  const k = s && s.k + may();
  if (!ms || !s || lockKey === k) return;
  lockKey = k; locked = true;
  ms.metadata = new MediaMetadata({ title: s.title, artist: s.artist || "iTape", album: t.d.title, artwork: [{ src: pic(s), sizes: "640x640", type: "image/jpeg" }] });
  for (const [n, f] of [["pause", silent], ["play", hear], ["previoustrack", null], ["seekto", null], ["nexttrack", may() ? () => cmd("next", { k: t.queue[0]?.k }) : null]]) try { ms.setActionHandler(n, f); } catch { /* kennt dieser Browser nicht */ }
}

// ---------- Beitreten und gehen ----------
const unlock = () => { P.stop(); pebble.send("stop"); S.unlock(); }; // direkt im Tippen, sonst darf die App keinen Ton starten
function enter() { t.joined = t.hears = true; t.blocked = false; wake(); clearInterval(clockT); clockT = setInterval(() => S.clock(3), 60000); }
async function join() {
  const f = $("#partyname"), n = f?.value.trim();
  if (f && !n) { f.focus(); return toast("Wie heißt du? Dann sehen die anderen, wer da ist."); }
  if (n) store.set("name", n);
  unlock(); enter(); const me = t;
  await S.clock();
  if (t !== me) return;
  draw(true); apply(); poll();
}
let creating = false;
/** Ein Tipp: Party erstellen, beitreten, Musik läuft. what = "all", "" (leer) oder die Kennung einer Playlist */
export async function create(what) {
  if (creating) return;
  if (deps.lib().party) { toast("Deine Party ist noch offen."); location.hash = "#/party"; return; }
  creating = true; unlock();
  try {
    const [r] = await Promise.all([api.call("party_create", { pool: what === "all" ? "all" : what ? "playlist" : "", playlist: what && what !== "all" ? what : undefined, name: name(), play: true }), S.clock(4)]);
    deps.lib().party = { token: r.token, title: r.title }; fresh = r.token; location.hash = "#party=" + r.token;
  } catch (e) { S.stop(); toast(e.message); } finally { creating = false; }
}
let fresh = "";
function hear() { if (!t?.joined) return; P.stop(); S.unlock(); t.hears = true; t.blocked = false; lockKey = ""; apply(); poll(); }
function silent() { if (!t) return; t.hears = false; t.blocked = false; S.stop(); draw(); poll(); }
S.onBlocked(() => { if (t) { t.blocked = true; draw(); poll(); } });
function end() {
  clearTimeout(pollT); clearInterval(clockT); clearInterval(beat); live = again = false;
  const w = ws; ws = null; w?.close();
  S.stop(); awake?.release?.().catch(() => {}); awake = null;
  if (locked) { locked = false; lockKey = ""; P.handlers(); ms.metadata = null; }
}
/** Andere Seite geöffnet: Party verlassen. */
export function leave() {
  if (!t) return;
  if (t.joined) call("party_do", { what: "leave" }).catch(() => {});
  end(); t = null; drawn = "";
}
addEventListener("pagehide", () => { if (t?.joined) call("party_do", { what: "leave" }).catch(() => {}); });
addEventListener("pageshow", (e) => { if (e.persisted && t) poll(); });

/** Adresse #party=… geöffnet */
export function show(token) {
  if (t?.token !== token) { leave(); t = { token }; if (fresh === token) enter(); fresh = ""; connect(); poll(); }
  draw(true);
}
async function cmd(what, body = {}) { try { await call("party_do", { what, ...body }); } catch (e) { toast(e.message); } await poll(); }

// ---------- Anzeige ----------
let drawn = "";
function draw(force) {
  if (!t) return;
  const d = t.d, sig = JSON.stringify([t.joined, t.hears, t.blocked, t.error, t.over, d && [d.title, d.mine, d.control, d.playing, d.people], t.queue?.map((x) => [x.k, x.coverUrl?.split("?")[0]])]);
  if (!force && sig === drawn) return tick();
  const f = $("#partyname"), typed = f?.value, typing = f && document.activeElement === f;
  if (typing && !t.joined && !force) return; // beim Tippen nicht stören
  drawn = sig;
  $("#bar").innerHTML = html`<div><a class="icon sq" href="#/" aria-label="Party verlassen" title="Party verlassen">${icon("back")}</a></div><div>${t.joined && d ? html`<button class="btn btn-ghost" data-act="party-invite">${icon("share")}Einladen</button>${d.mine ? html`<button class="icon sq" data-act="party-menu" aria-label="Mehr" title="Mehr">${icon("more")}</button>` : ""}` : ""}</div>`;
  main.innerHTML = t.over ? html`<div class="blank"><h1>Die Party ist vorbei</h1><p class="muted">Frag nach einem neuen Link.</p><p style="margin-top:12px"><a class="btn btn-ghost" href="#/">Zu iTape</a></p></div>`
    : t.error ? html`<div class="blank"><h1>Das geht gerade nicht</h1><p class="muted">${t.error}</p></div>`
    : !d ? html`<p class="muted">Wird geladen</p>` : t.joined ? room() : door();
  if (d) document.title = d.title;
  const g = $("#partyname"); if (g && typed !== undefined) { g.value = typed; if (typing) g.focus(); }
  const box = $(".qrbox", main); if (box) box.innerHTML = qr.svg(link(), "QR-Code für die Party"); // nur selbst erzeugte Zeichen
  tick();
}
const there = (d) => d.people.length === 1 ? "1 Person ist da" : d.people.length ? d.people.length + " Leute sind da" : "Noch niemand da";
const door = () => {
  const d = t.d;
  return html`<div class="login party-door"><div><h1>${d.title}</h1><p class="muted" style="margin-top:8px">${d.mine ? "Deine Party" : "Party von " + d.host}. ${there(d)}.</p></div>
    ${api.loggedIn() ? "" : html`<label class="field"><span>Dein Name</span><input id="partyname" maxlength="40" value="${name()}" autocomplete="off"></label>`}
    <button class="btn btn-main" data-act="party-join">Mitmachen</button></div>`;
};

function room() {
  const d = t.d, [s, ...rest] = t.queue, on = t.hears && !t.blocked;
  const who = (x) => [x.artist, x.bg ? "" : "Wunsch von " + x.by].filter(Boolean).join(" · ");
  const row = (x, i) => html`<li class="row"><div class="open">${cover(x)}<span style="min-width:0"><b class="cut">${x.title}</b><span class="sub cut">${who(x)}</span></span><span class="end num">${time(x.dur)}</span></div>
    ${may() && i ? html`<button class="icon" data-act="party-up" data-k="${x.k}" aria-label="${x.title} als Nächstes spielen" title="Als Nächstes spielen">${icon("up1")}</button>` : ""}${may() || x.mine ? html`<button class="icon" data-act="party-remove" data-k="${x.k}" aria-label="${x.title} entfernen" title="Entfernen">${icon("x")}</button>` : ""}</li>`;
  return html`<div class="party"><section class="party-now">
      ${s ? html`<div class="party-song">${cover(s)}<div style="min-width:0"><h1>${s.title}</h1><p class="sub">${who(s)}</p></div></div>
        <div class="prog party-prog"><i></i></div><div class="times num"><span class="p-now"></span><span>${time(s.dur)}</span></div>`
        : html`<div class="party-empty"><h1>${d.title}</h1><p class="muted">Die Warteschlange ist leer. Füg den ersten Song hinzu, dann geht es los.</p></div>`}
      <div class="party-ctl">${s && may() ? html`<button class="playbtn" data-act="party-toggle" aria-label="${d.playing ? "Pause für alle" : "Für alle abspielen"}" title="${d.playing ? "Pause für alle" : "Für alle abspielen"}">${icon(d.playing ? "pause" : "play")}</button><button class="icon" data-act="party-next" data-k="${s.k}" aria-label="Überspringen" title="Überspringen">${icon("next")}</button>` : ""}
        <button class="btn ${t.blocked ? "btn-main" : "btn-ghost"}" data-act="party-sound">${icon(on ? "sound" : "mute")}${t.blocked ? "Weiter mithören" : on ? "Ton an" : "Ton aus"}</button>${on ? html`<button class="link-btn" data-act="party-tune">Klingt es versetzt?</button>` : ""}</div>
      ${s && !may() && !d.playing ? html`<p class="muted party-wait">Gerade ist Pause. ${d.host} startet die Musik.</p>` : ""}
      <button class="wide" data-act="party-add">${icon("plus")}Song hinzufügen</button></section>
    <section class="party-queue"><h2>Als Nächstes</h2>${rest.length ? html`<ul class="rows">${rest.map(row)}</ul>` : html`<p class="muted">Noch nichts. Jeder hier kann Songs hinzufügen.</p>`}</section>
    <aside class="party-side"><div class="qrbox"></div><p class="small muted">Scannen und mitmachen</p><h2>${there(d)}</h2>
      <ul class="party-people">${d.people.map((p) => html`<li title="${p.hears ? "Hört mit" : "Ton aus"}">${icon(p.hears ? "sound" : "mute")}<span class="cut">${p.name}${p.host ? " (Gastgeber)" : ""}</span></li>`)}</ul></aside></div>`;
}
function tick() {
  const s = t?.queue?.[0], d = t?.d, now = $(".p-now");
  if (!s || !d || !now) return;
  const at = Math.max(0, Math.min(s.dur, d.pos + (d.playing ? Math.max(0, S.serverNow() - d.at) / 1000 : 0)));
  now.textContent = time(at); $(".party-prog").style.setProperty("--p", (at / s.dur) * 100 + "%");
}

// ---------- Song hinzufügen ----------
async function picker() {
  const el = openSheet(html`<div class="stack party-pick"><h2>Song hinzufügen</h2><input type="search" id="partyq" placeholder="Suchen" aria-label="Songs suchen" autocomplete="off"><div class="party-list"><p class="muted">Wird geladen</p></div></div>`);
  const box = $(".party-list", el), me = t, own = api.loggedIn() ? deps.lib().songs : [], mineIds = new Set(own.map((s) => s.id));
  let pool = [], pub = [], q = "", no = 0, wait = 0;
  const show = () => {
    if (t !== me || !el.contains(box)) return;
    const hit = (s) => !q || (s.title + " " + (s.artist ?? "")).toLowerCase().includes(q), has = new Set(t.queue.slice(1).filter((x) => !x.bg).map((x) => x.id));
    const part = (h, l) => !l.length ? "" : html`<h3>${h}</h3><ul class="rows">${l.slice(0, 80).map((s) => html`<li class="row"><button class="open" data-add="${s.id}" ${has.has(s.id) ? "disabled" : ""}>${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut">${s.artist || s.by || ""}</span></span><span class="end">${icon(has.has(s.id) ? "check" : "plus")}</span></button></li>`)}</ul>`;
    const a = pool.filter((s) => hit(s) && !mineIds.has(s.id)), b = own.filter(hit), c = pub.filter((s) => !mineIds.has(s.id) && !pool.some((x) => x.id === s.id));
    box.innerHTML = a.length + b.length + c.length ? html`${part("Von " + t.d.host, a)}${part("Deine Songs", b)}${part("Aus Discover", c)}` : html`<p class="muted">${q ? "Nichts gefunden." : "Hier gibt es noch keine Songs zur Auswahl."}</p>`;
  };
  const search = async () => { const n = ++no, r = await api.call("discover", { q }, true).catch(() => ({ songs: [] })); if (n === no) { pub = r.songs; show(); } };
  $("#partyq", el).oninput = (e) => { q = e.target.value.trim().toLowerCase(); show(); clearTimeout(wait); wait = setTimeout(search, 350); };
  box.onclick = async (e) => {
    const b = e.target.closest("[data-add]");
    if (!b || b.disabled) return;
    b.disabled = true;
    try {
      const r = await call("party_add", { song: b.dataset.add });
      toast(r.place === 0 ? "Läuft gleich." : r.place === 1 ? "Kommt als Nächstes." : `Auf Platz ${r.place} der Warteschlange.`);
      await poll();
    } catch (x) { toast(x.message); }
    show();
  };
  pool = (await call("party_songs").catch(() => ({ songs: [] }))).songs; show(); search();
}
function invite() {
  const el = openSheet(html`<div class="stack"><h2>Zur Party einladen</h2><div class="qrbox"></div><p class="small muted">Mit der Handy-Kamera scannen. Dafür braucht niemand ein Konto oder eine App.</p>
    <div class="row-btns">${navigator.share ? html`<button class="btn btn-main" data-do="send">${icon("share")}Senden</button>` : ""}<button class="btn ${navigator.share ? "btn-ghost" : "btn-main"}" data-do="copy">Link kopieren</button></div></div>`);
  $(".qrbox", el).innerHTML = qr.svg(link(), "QR-Code für die Party");
  $(".row-btns", el).onclick = (e) => {
    const d = e.target.closest("[data-do]")?.dataset.do;
    if (d === "copy") deps.copy(link());
    if (d === "send") navigator.share({ title: t.d.title, text: `Komm zur Party „${t.d.title}“ auf iTape`, url: link() }).catch(() => {});
  };
}
function tuning() {
  const el = openSheet(html`<div class="stack"><h2>Klingt es versetzt?</h2><p class="muted">Bluetooth-Lautsprecher geben den Ton oft etwas später aus. Kommt dieses Gerät zu spät, tippe auf „Früher“, bis es zu den anderen passt.</p>
    <div class="party-tune"><button class="btn btn-ghost" data-n="-25">Später</button><b class="num"></b><button class="btn btn-ghost" data-n="25">Früher</button></div><p class="small muted">Gilt nur für dieses Gerät und bleibt gespeichert.</p></div>`);
  const say = () => { $("b", el).textContent = S.tune ? `${Math.abs(S.tune)} ms ${S.tune > 0 ? "früher" : "später"}` : "Normal"; };
  $(".party-tune", el).onclick = (e) => { const b = e.target.closest("[data-n]"); if (b) { S.setTune(S.tune + +b.dataset.n); say(); } };
  say();
}

// ---------- Party öffnen ----------
/** Seite „Party“ im Menü: öffnen oder zur laufenden zurück */
export function page() {
  const lib = deps.lib();
  if (!api.loggedIn()) return html`<div class="blank"><h1>Party</h1><p class="muted">Lade Leute mit Link oder QR-Code ein. Alle hören gleichzeitig dasselbe und füllen die Warteschlange. Zum Öffnen brauchst du ein Konto, deine Gäste nicht.</p><p style="margin-top:12px"><a class="btn btn-main" href="#/anmelden/neu">Konto erstellen</a></p></div>`;
  if (lib.party) return html`<div class="page"><div class="head"><div><h1>${lib.party.title}</h1><p class="sub">Deine Party ist offen</p></div></div><div class="row-btns"><a class="btn btn-main" href="#party=${lib.party.token}">Zur Party</a><button class="btn btn-danger" data-act="party-close" data-token="${lib.party.token}">Party beenden</button></div></div>`;
  const lists = lib.playlists.filter((p) => p.mine !== false && p.songs.length), last = store.get("party.pool", "all"), now = last === "all" || last === "" || lists.some((p) => p.id === last) ? last : "all";
  return html`<div class="page party-new"><div><h1>Party</h1><p class="muted">Alle hören gleichzeitig dasselbe und füllen die Warteschlange. Link und QR-Code zum Einladen bekommst du direkt danach.</p></div>
    <button class="btn btn-main" data-act="party-create">Party erstellen</button>
    <div class="party-set"><label><span>Musik</span><select id="partypool"><option value="all" ${now === "all" ? "selected" : ""}>Alle meine Songs, gemischt</option>${lists.map((p) => html`<option value="${p.id}" ${p.id === now ? "selected" : ""}>${p.title}</option>`)}<option value="" ${now === "" ? "selected" : ""}>Leer starten</option></select></label>
      <button data-act="party-name"><span>Dein Name</span><b class="cut">${name()}</b><span class="muted">Ändern</span></button></div>
    <p class="small muted">Gäste sehen die ausgewählte Musik und können sie sich wünschen. Alles andere bleibt privat.</p></div>`;
}
document.addEventListener("change", (e) => { if (e.target.id === "partypool") store.set("party.pool", e.target.value); });
/** Name, der in jeder Party gilt. Liegt im Konto, also auf allen Geräten gleich. */
function rename() {
  form("Dein Name", html`${field("So sehen dich die anderen in jeder Party", "n", name(), html`maxlength="40" required autocomplete="off"`)}`, "Speichern", async (f) => {
    const r = await api.call("prefs_save", { name: f.get("n").trim() }); deps.lib().name = r.name; toast("Name gespeichert."); deps.render();
  });
}
const close = (token) => form("Party beenden?", html`<p class="muted">Die Musik stoppt bei allen und der Link gilt nicht mehr.</p>`, "Beenden", async () => {
  await api.call("party_do", { token, what: "close" }); delete deps.lib().party;
  if (t) { end(); t = null; drawn = ""; }
  if (location.hash === "#/party") deps.render(); else location.hash = "#/party";
}, true);

export const actions = {
  "party-join": join, "party-create": () => create($("#partypool")?.value ?? "all"), "party-name": rename, "party-invite": invite, "party-add": picker, "party-tune": tuning,
  "party-sound": () => t.hears && !t.blocked ? silent() : hear(),
  "party-toggle": () => cmd(t.d.playing ? "pause" : "play"), "party-next": (d) => cmd("next", { k: d.k }),
  "party-up": (d) => cmd("up", { k: d.k }), "party-remove": (d) => cmd("remove", { k: d.k }), "party-close": (d) => close(d.token),
  "party-menu": () => menu(t.d.title, [{ label: t.d.control ? "Gäste dürfen nicht mehr steuern" : "Gäste dürfen steuern", run: () => cmd("control", { on: !t.d.control }) }, { label: "Party beenden", bad: true, run: () => close(t.token) }]),
};
