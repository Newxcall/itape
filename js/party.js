// Party: alle hören gleichzeitig dasselbe und teilen sich eine Warteschlange. Es gibt dafür keine eigene Ansicht: Der normale Player zeigt und steuert
// dann die Party (player.js leitet alles hierher). Den Takt macht sync.js, die Regeln der Server (party.js dort).
import * as api from "./api.js";
import * as qr from "./qr.js";
import * as P from "./player.js";
import * as pebble from "./pebble.js";
import * as S from "./sync.js";
import { openBig } from "./parts.js";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";
import { $, html, icon, store, toast, form, field, openSheet, closeSheet } from "./util.js";

let deps = null; // { lib, lookup, copy, render, needAccount }
let t = null; // laufende Party: { token, hears, blocked, d (Stand vom Server), queue, until, ready }
export const setup = (d) => { deps = d; };
const linkOf = (token) => location.href.split("#")[0] + "#party=" + token;
const key = () => { let k = store.get("party.key"); if (!k) { k = crypto.randomUUID().replaceAll("-", "") + "x"; store.set("party.key", k); } return k; };
// Der festgelegte Name gilt immer. Ohne ihn: Profilname, zuletzt benutzter Name, sonst der Anmeldename.
export const name = () => deps.lib().name || deps.lib().profile?.name || store.get("name", "") || api.email().split("@")[0];
const call = (a, b = {}) => api.call(a, { token: t?.token, key: key(), name: name(), ...b }, !api.loggedIn());
const may = () => t.d.mine || t.d.control;
const denied = () => toast(`Das kann hier nur ${t.d.host}. Songs hinzufügen geht trotzdem.`);

// ---------- Verbindung ----------
// Der Server meldet Änderungen sofort über eine offene Leitung. Fällt sie aus, fragt die App alle 2 Sekunden nach.
let ws = null, live = false, beat = 0, pollT = 0, busy = false, again = false, clockT = 0, pending = 0;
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
  w.onclose = () => { if (ws !== w) return; live = false; clearInterval(beat); setTimeout(() => { if (t === me && ws === w) connect(); }, 5000); };
}
async function poll() {
  if (!t) return;
  if (busy || pending) { again = true; return; }
  clearTimeout(pollT); busy = true; again = false;
  const me = t;
  try {
    const good = t.queue && t.until - Date.now() > 600000 && !t.stale; // Adressen laufen nach 2 Stunden ab, vorher neue holen
    const d = await call("party_state", { rev: good ? t.d.rev : 0, join: true, hears: t.hears && !t.blocked });
    if (t !== me) return;
    if (pending) { again = true; return; } // inzwischen hat hier jemand etwas gedrückt: dieser Stand ist schon alt
    if (!d.same) { t.queue = d.queue.map(entry); t.until = d.until; t.stale = false; }
    t.d = d; apply();
  } catch (e) {
    if (t !== me) return;
    if (e.over) { if (deps.lib().party?.token === me.token) delete deps.lib().party; finish(); toast("Die Party ist vorbei."); return; }
    if (!t.d) { finish(); toast(e.message); }
  } finally {
    busy = false;
    if (t) { if ((again || t !== me) && !pending) poll(); else if (!pending && (!document.hidden || t.hears)) pollT = setTimeout(poll, live ? 9000 : 2000); }
  }
}
// Ein Song, wie ihn der Player kennt. Gehört er auch zur eigenen Bibliothek, nimmt der Player den von dort (mit Kommentaren, Menü und so weiter).
const entry = (x) => ({ ...x, song: x.id, obj: { id: x.id, title: x.title, artist: x.artist, coverUrl: x.coverUrl, lyrics: x.lyrics, comments: [], team: true, current: "party-" + x.id, versions: [{ id: "party-" + x.id, label: "", duration: x.dur, peaks: x.peaks ?? [], url: x.url }] } });
export const song = (id) => t?.queue?.find((x) => x.song === id)?.obj;

// Läuft ein Song ab, geht es nach der Uhr sofort weiter. Auf den Server muss dafür niemand warten. (Gleiche Regel wie im Server.)
function advance() {
  let moved = false;
  while (t.d.playing && t.queue.length) {
    const end = t.d.at + (t.queue[0].dur - t.d.pos) * 1000;
    if (S.serverNow() < end) break;
    moved = t.stale = true;
    if (t.queue.length === 1) { t.d = { ...t.d, playing: false, pos: t.queue[0].dur }; break; }
    t.queue = t.queue.slice(1); t.d = { ...t.d, at: end, pos: 0 };
  }
  if (moved) { clearTimeout(pollT); pollT = setTimeout(poll, 300 + Math.random() * 1200); } // nicht alle im selben Augenblick
  return moved;
}
let shown = "";
function apply() {
  if (!t?.d) return;
  advance();
  const s = t.queue[0];
  if (t.hears && !t.blocked && t.ready) S.set(s ? { k: s.k, url: s.url, dur: s.dur, loud: s.loud, playing: t.d.playing, pos: t.d.pos, at: t.d.at, next: t.queue[1] } : { k: "" });
  const sig = JSON.stringify([t.d.playing, t.blocked, t.hears, t.d.host, t.d.control, t.d.people, t.queue.map((x) => [x.k, x.coverUrl?.split("?")[0], !!x.peaks])]);
  if (sig !== shown) { shown = sig; P.mirror(t.queue, t.d.playing && !t.blocked); drawRoom(); }
}
setInterval(() => { if (!t?.d) return; if (advance()) apply(); else P.pulse(); }, 250);
document.addEventListener("visibilitychange", () => { if (t?.d && !document.hidden) { S.clock(3); poll(); } });
S.onEnded(() => { if (t?.d && advance()) apply(); });
S.onBlocked(() => { if (t) { t.blocked = true; apply(); poll(); } }); // Anruf, andere Musik, Kopfhörer weg: Play im Player holt den Ton zurück

// Sofort anzeigen, was gedrückt wurde. Der Server bestätigt oder berichtigt es einen Moment später.
async function cmd(what, body = {}, guess) {
  if (guess) { Object.assign(t.d, guess); apply(); }
  pending++;
  try { await call(what === "start" ? "party_play" : what === "add" ? "party_add" : "party_do", { what, ...body }).then((r) => { if (what === "add") toast(r.place === 0 ? "Läuft gleich." : r.place === 1 ? "Kommt als Nächstes." : `Auf Platz ${r.place} der Warteschlange.`); }); }
  catch (e) { toast(e.message); } finally { pending--; if (t) t.stale = true; }
  await poll();
}

// ---------- Was der Player in der Party macht ----------
const pos = () => !t?.d ? 0 : !t.d.playing ? t.d.pos : Math.max(t.d.pos, Math.min(t.queue[0]?.dur ?? 0, t.d.pos + (S.serverNow() - t.d.at) / 1000));
const remote = {
  position: pos,
  get n() { return t?.d?.people.length ?? 1; },
  get label() { return !t?.d ? "Party" : t.d.mine ? "Deine Party" : "Party von " + t.d.host; },
  can: (x) => may() || x.mine,
  play(list, at) {
    if (!t.d) return;
    if (!may()) return denied();
    const first = deps.lookup(list[0].song);
    if (list[0].version && first && first.current !== list[0].version) toast("In der Party läuft immer die aktuelle Version.");
    sound(); cmd("start", { songs: list.slice(0, 100).map((x) => x.song), pos: at });
  },
  toggle() {
    if (!t.d) return;
    if (t.blocked) { sound(); if (t.d.playing) return; }
    if (!may()) return t.d.playing ? setSound(!t.hears) : toast(`Gerade ist Pause. ${t.d.host} startet die Musik.`);
    if (t.d.playing) cmd("pause", {}, { playing: false, pos: pos() }); else cmd("play");
  },
  next() { if (!may()) return denied(); const s = t.queue[0]; if (!s) return; if (t.queue.length > 1) { t.queue = t.queue.slice(1); cmd("next", { k: s.k }, { pos: 0, playing: true, at: S.serverNow() + 1200 }); } else cmd("next", { k: s.k }); },
  prev() { if (!may()) return denied(); if (pos() > 4) return remote.seek(0); cmd("prev", { k: t.queue[0]?.k }); },
  seek(s) { if (!may()) return denied(); cmd("seek", { pos: s }, t.d.playing ? { pos: s, at: S.serverNow() + 700 } : { pos: s }); },
  jump(i) { if (!may()) return denied(); sound(); cmd("jump", { k: t.queue[i]?.k }); },
  add(x) { cmd("add", { song: x.song }); },
  remove(i) { const x = t.queue[i]; if (!x) return; if (!remote.can(x)) return denied(); t.queue = t.queue.filter((y) => y !== x); cmd("remove", { k: x.k }, {}); },
  shuffle() { if (!may()) return denied(); cmd("shuffle"); toast("Warteschlange gemischt."); },
  stop() { leave(); },
};

// ---------- Starten, beitreten, gehen ----------
function sound() { if (!t.blocked) return; S.unlock(); t.blocked = false; t.hears = true; apply(); } // muss direkt im Tippen passieren
function setSound(on) { t.hears = on; t.blocked = false; if (on) S.unlock(); else S.stop(); apply(); poll(); }
function begin(token, blocked = false) {
  const me = t = { token, hears: true, blocked };
  sessionStorage.setItem("party", token); shown = "";
  P.setParty(remote); connect(); poll();
  S.clock().then(() => { if (t === me) { t.ready = true; apply(); } });
  clearInterval(clockT); clockT = setInterval(() => S.clock(3), 60000);
}
function finish() {
  clearTimeout(pollT); clearInterval(clockT); clearInterval(beat); live = again = false;
  const w = ws; ws = null; w?.close();
  S.stop(); t = null; sessionStorage.removeItem("party"); P.setParty(null);
  if ($("#room")) closeSheet();
}
function leave() { if (!t) return; call("party_do", { what: "leave" }).catch(() => {}); finish(); }
const bye = () => { if (t) call("party_do", { what: "leave" }).catch(() => {}); };
addEventListener("pagehide", bye);
addEventListener("pageshow", (e) => { if (e.persisted && t) poll(); });
/** Nach dem Neuladen der Seite: noch dabei, der Ton kommt mit dem nächsten Tippen auf Play */
export function resume() { const k = sessionStorage.getItem("party"); if (k && !t) begin(k, true); }

let starting = false;
async function start() {
  if (starting) return;
  // Was gerade läuft, nimmt die Party mit
  const q = P.state.index >= 0 ? P.state.queue.slice(P.state.index, P.state.index + 100).map((x) => x.song) : [], on = P.state.playing, at = P.position() + (on ? 1 : 0);
  starting = true; S.unlock();
  try {
    const old = deps.lib().party, r = old ?? await api.call("party_create", { songs: q, pos: at, play: on, name: name() });
    deps.lib().party = { token: r.token, title: r.title };
    P.stop(); pebble.send("stop"); begin(r.token); room();
  } catch (e) { S.stop(); toast(e.message); } finally { starting = false; }
}
/** Party-Knopf: läuft eine, zeigt er Einladen und Leute. Sonst startet er eine. */
function open() {
  if (t) return room();
  if (!api.loggedIn()) return deps.needAccount("Zum Starten einer Party brauchst du ein Konto");
  if (deps.lib().name) return start();
  form("Party starten", html`${field("Dein Name", "n", name(), html`maxlength="40" required autocomplete="off"`)}<p class="small muted">So sehen dich die anderen. iTape merkt sich den Namen, ändern kannst du ihn in den Einstellungen.</p>`, "Starten", (f) => {
    const n = f.get("n").trim(); if (!n) return;
    S.unlock(); deps.lib().name = n; api.call("prefs_save", { name: n }).catch((x) => toast(x.message)); setTimeout(start); // Blatt ist dann zu
  });
}
/** Link oder QR-Code geöffnet: kurz fragen (ohne Tippen darf kein Browser Ton abspielen), dann ist man drin. */
export async function door(token) {
  if (t?.token === token) return openBig();
  let d;
  try { d = await api.call("party_state", { token }, !api.loggedIn()); } catch (e) { return toast(e.over ? "Diese Party ist vorbei." : e.message); }
  const n = d.people.length;
  form(d.mine ? "Deine Party" : "Party von " + d.host, html`<p class="muted">${n > 1 ? n + " Leute hören gerade zusammen." : "Hört gemeinsam Musik."} ${d.queue[0] ? `Es läuft „${d.queue[0].title}“.` : ""}</p>
    ${api.loggedIn() ? "" : field("Dein Name", "n", name(), html`maxlength="40" required autocomplete="off"`)}`, "Mitmachen", (f) => {
    const who = f.get("n")?.trim(); if (who) store.set("name", who);
    S.unlock(); if (t) leave(); P.stop(); pebble.send("stop"); begin(token);
    const me = t, see = setInterval(() => { if (t !== me || t.d) clearInterval(see); if (t === me && t.d?.playing !== undefined && t.queue.length) openBig(); }, 100);
  }, false, "Nicht jetzt");
}
async function close() {
  const l = t.queue.filter((x) => deps.lookup(x.song) && !deps.lookup(x.song).team).map((x) => ({ song: x.song })), on = t.d.playing && t.hears && !t.blocked, at = pos(), same = l[0]?.song === t.queue[0]?.song;
  try { await call("party_do", { what: "close" }); } catch (e) { if (!e.over) return toast(e.message); }
  delete deps.lib().party; finish(); toast("Party beendet.");
  if (on && l.length) P.play(l, 0, same ? at : 0, true); // für dich läuft die Musik weiter
}

// ---------- Blatt mit Einladen und Leuten ----------
function room() {
  const link = linkOf(t.token), el = openSheet(html`<div class="stack" id="room"><h2></h2><div class="qrbox"></div>
    <div class="row-btns">${navigator.share ? html`<button class="btn btn-main" data-do="send">${icon("share")}Einladen</button>` : ""}<button class="btn ${navigator.share ? "btn-ghost" : "btn-main"}" data-do="copy">${icon("link")}Link kopieren</button></div>
    <ul class="party-people"></ul><div class="room-set"></div><div class="row-btns room-end"></div></div>`);
  $(".qrbox", el).innerHTML = qr.svg(link, "QR-Code für die Party"); // nur selbst erzeugte Zeichen
  $("#room").onclick = (e) => {
    const d = e.target.closest("[data-do]")?.dataset.do;
    if (d === "copy") deps.copy(link);
    if (d === "send") navigator.share({ title: "Party auf iTape", text: "Hör mit mir zusammen Musik auf iTape", url: link }).catch(() => {});
    if (d === "tune") tuning();
    if (d === "leave") { closeSheet(); leave(); toast("Du hast die Party verlassen."); }
    if (d === "end") { closeSheet(); close(); }
  };
  $("#room").onchange = (e) => { if (e.target.id === "p-sound") setSound(e.target.checked); if (e.target.id === "p-control") cmd("control", { on: e.target.checked }); };
  drawRoom();
}
function drawRoom() {
  const el = $("#room"); if (!el || !t?.d) return;
  const d = t.d, n = d.people.length;
  $("h2", el).textContent = remote.label + (n > 1 ? `, ${n} Leute` : "");
  $(".party-people", el).innerHTML = html`${d.people.map((p) => html`<li>${icon(p.hears ? "sound" : "mute")}<span class="cut">${p.name}${p.host ? " (Gastgeber)" : ""}</span></li>`)}`;
  $(".room-set", el).innerHTML = html`<label class="check"><input type="checkbox" id="p-sound" ${t.hears && !t.blocked ? "checked" : ""}>Ton auf diesem Gerät</label>
    ${d.mine ? html`<label class="check"><input type="checkbox" id="p-control" ${d.control ? "checked" : ""}>Alle dürfen abspielen und überspringen</label>` : ""}<button class="link-btn" data-do="tune">Klingt es versetzt?</button>`;
  $(".room-end", el).innerHTML = d.mine ? html`<button class="btn btn-danger" data-do="end">Party beenden</button>` : html`<button class="btn btn-danger" data-do="leave">Party verlassen</button>`;
}
function tuning() {
  const el = openSheet(html`<div class="stack"><h2>Klingt es versetzt?</h2><p class="muted">Bluetooth-Lautsprecher geben den Ton oft etwas später aus. Kommt dieses Gerät zu spät, tippe auf „Früher“, bis es zu den anderen passt.</p>
    <div class="party-tune"><button class="btn btn-ghost" data-n="-25">Später</button><b class="num"></b><button class="btn btn-ghost" data-n="25">Früher</button></div><p class="small muted">Gilt nur für dieses Gerät und bleibt gespeichert.</p></div>`);
  const say = () => { $("b", el).textContent = S.tune ? `${Math.abs(S.tune)} ms ${S.tune > 0 ? "früher" : "später"}` : "Normal"; };
  $(".party-tune", el).onclick = (e) => { const b = e.target.closest("[data-n]"); if (b) { S.setTune(S.tune + +b.dataset.n); say(); } };
  say();
}
/** Name, der in jeder Party gilt. Liegt im Konto, also auf allen Geräten gleich. */
function rename() {
  form("Dein Name", html`${field("So sehen dich die anderen in jeder Party", "n", name(), html`maxlength="40" required autocomplete="off"`)}`, "Speichern", async (f) => {
    const r = await api.call("prefs_save", { name: f.get("n").trim() }); deps.lib().name = r.name; toast("Name gespeichert."); deps.render();
  });
}
export const actions = { party: open, "party-name": rename };
