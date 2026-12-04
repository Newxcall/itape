// iTape – Seiten und Aktionen der App.
import * as api from "./api.js";
import * as P from "./player.js";
import * as offline from "./offline.js";
import * as up from "./upload.js";
import * as local from "./local.js";
import { cover, wave, comments, drawPlayer, openBig, closeBig, setTab, setGuest, tick } from "./parts.js";
import { $, $$, html, icon, time, mb, store, toast, menu, form, field, openSheet, closeSheet } from "./util.js";

const { call } = api, main = $("#main");
const EMPTY = { songs: [], playlists: [], shares: [], used: 0 };
let lib = api.loggedIn() ? store.get("lib") ?? EMPTY : EMPTY;
let loaded = false, loadedAt = 0, filter = { q: "", sort: store.get("sort", "neu"), fav: false };
let guest = null; // geteilter Link: { token, password, data, error, need }

const songs = () => guest ? guest.data?.songs ?? [] : lib.songs;
const song = (id) => songs().find((s) => s.id === id);
const currentOf = (s) => s.versions.find((v) => v.id === s.current) ?? s.versions[0];

// ---------- Daten ----------
async function reload() {
  if (guest) {
    guest.data = await call("share_open", { token: guest.token, password: guest.password, refresh: true }, true);
  } else {
    const mine = api.loggedIn(), got = await call("library");
    if (mine !== api.loggedIn()) return; // inzwischen an- oder abgemeldet
    lib = got; loaded = true;
    if (mine) store.set("lib", lib);
    if (lib.plan?.abo) store.del("pay");
    if (mine) offline.sync(lib.songs.filter((s) => s.fav).map((s) => ({ id: currentOf(s).id, url: api.full(currentOf(s).url) })), render);
  }
  loadedAt = Date.now();
  P.cleanQueue(); drawPlayer();
}
const background = () => reload().then(render).catch((e) => { if (!e.offline) toast(e.message); });
// Aktion ausführen, danach alles frisch holen
async function act(action, body) { const r = await call(action, body); await reload(); render(); return r; }
const tryAct = (action, body, msg) => act(action, body).then(() => msg && toast(msg), (e) => toast(e.message));

// ---------- Seiten ----------
const day = (t) => new Date(t * 1000).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: new Date(t * 1000).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
const length = (sec) => { const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60; return h ? `${h} Std. ${m} Min.` : m ? `${m} Min. ${Math.floor(sec % 60)} Sek.` : `${Math.floor(sec)} Sek.`; };
// Zeile in einer Liste. Mit Nummer (in Playlists) steht vorn die Nummer, sonst das Cover.
const row = (s, list, extra = "", n = 0) => {
  const v = currentOf(s), here = offline.saved.has(v.id), shared = !guest && lib.shares.some((x) => x.active && x.target === s.id);
  return html`<li class="row ${!navigator.onLine && !here && (guest || api.loggedIn()) ? "off" : ""}" data-song="${s.id}"><button class="open ${n ? "nr" : ""}" data-act="play" data-id="${s.id}" data-list="${list}">${n ? html`<span class="no num">${n}</span>` : cover(s)}
    <span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut num">${[n ? "" : s.artist, guest ? "" : day(s.created), v.duration ? time(v.duration) : ""].filter(Boolean).join(" · ")}</span></span>
    <span class="end">${here ? html`<span role="img" aria-label="Offline gespeichert" title="Offline gespeichert">${icon("down")}</span>` : ""}${shared ? html`<span role="img" aria-label="Geteilt" title="Geteilt">${icon("globe")}</span>` : ""}</span></button>
    ${guest ? html`<a class="icon" href="#s=${guest.token}/${s.id}" aria-label="${s.title} öffnen"><svg style="transform:scaleX(-1)"><use href="#i-back"/></svg></a>`
      : html`<button class="icon" data-act="menu" data-id="${s.id}" ${extra} aria-label="Mehr zu ${s.title}">${icon("more")}</button>`}</li>`;
};
// Kachel auf der Startseite: Cover mit Abspielknopf, darunter Titel, Künstler und die drei Punkte
const tile = (o) => html`<li class="tile" data-song="${o.menu === "menu" ? o.id : ""}"><a href="${o.href}">${cover(o.song)}<b class="cut">${o.title}</b><span class="sub cut">${o.sub}</span></a>
  ${o.song ? html`<button class="go" data-act="play" data-id="${o.song.id}" data-list="${o.list}" aria-label="${o.title} abspielen">${icon("play")}</button>` : ""}
  <button class="dots" data-act="${o.menu}" data-id="${o.id}" aria-label="Mehr zu ${o.title}">${icon("more")}</button></li>`;
const loose = () => { const used = new Set(lib.playlists.flatMap((p) => p.songs)); return lib.songs.filter((s) => !used.has(s.id)); };
// Aufbau von Playlist und Song: links das Cover, rechts Titel, Abspielknopf und Inhalt
const split = (s, title, sub, buttons, body) => html`<div class="split"><div class="art">${cover(s, true)}</div><div class="side"><div class="song-info"><div style="min-width:0"><h1>${title}</h1><p class="sub">${sub}</p></div><div class="acts">${buttons}</div></div>${body}</div></div>`;
const playBtn = (id, list) => html`<button class="playbtn" data-act="play" data-id="${id}" data-list="${list}" aria-label="Abspielen">${icon("play")}</button>`;
const shuffleBtn = (list) => html`<button class="icon" data-act="shuffle" data-list="${list}" aria-label="Zufällig abspielen">${icon("shuffle")}</button>`;

function visible() {
  const q = filter.q.trim().toLowerCase(), by = { titel: (a, b) => a.title.localeCompare(b.title, "de"), kuenstler: (a, b) => a.artist.localeCompare(b.artist, "de") || a.title.localeCompare(b.title, "de"), alt: (a, b) => a.created - b.created }[filter.sort];
  const l = lib.songs.filter((s) => (!filter.fav || s.fav) && (!q || (s.title + " " + s.artist).toLowerCase().includes(q)));
  return by ? l.sort(by) : l;
}
const listHtml = () => {
  const l = visible();
  return l.length ? html`<ul class="rows">${l.map((s) => row(s, "lib"))}</ul>` : html`<p class="muted">${filter.q ? "Kein Song passt zur Suche." : "Noch keine Favoriten. Tippe bei einem Song auf die drei Punkte."}</p>`;
};

const pages = {
  library() {
    if (!lib.songs.length && !lib.playlists.length) return loaded ? html`<div class="blank"><h1>Noch keine Songs</h1><p class="muted">${api.loggedIn() ? "Lade deinen ersten Song hoch. Am PC kannst du ihn einfach ins Fenster ziehen." : "Leg einfach los: 20 Songs gehen ohne Konto. Sie liegen dann nur auf diesem Gerät."}</p>
      ${api.loggedIn() ? "" : html`<p style="margin-top:14px"><a class="btn btn-ghost" href="#/anmelden">Ich habe schon ein Konto</a></p>`}</div>` : html`<p class="muted blank">Wird geladen</p>`;
    return html`<h1 class="sr">Bibliothek</h1><ul class="tiles">
      ${lib.playlists.map((p) => { const first = p.songs.map(song).find(Boolean); return tile({ id: p.id, title: p.title, sub: first?.artist || count(p.songs.length), song: first, href: "#/playlist/" + p.id, list: p.id, menu: "pl-menu" }); })}
      ${loose().map((s) => tile({ id: s.id, title: s.title, sub: s.artist || currentOf(s).label, song: s, href: "#/song/" + s.id, list: "loose", menu: "menu" }))}</ul>`;
  },

  songs() {
    return html`<div class="page"><div class="head"><h1>Alle Songs</h1><button class="btn btn-ghost" data-act="fav-filter" aria-pressed="${filter.fav}">${filter.fav ? "Alle Songs" : "Nur Favoriten"}</button></div>
      <div class="filter"><input id="q" type="search" placeholder="Suchen" aria-label="Suchen" value="${filter.q}"><select id="sort" aria-label="Sortieren">
        ${[["neu", "Neueste"], ["alt", "Älteste"], ["titel", "Titel"], ["kuenstler", "Künstler"]].map(([k, n]) => html`<option value="${k}" ${filter.sort === k ? "selected" : ""}>${n}</option>`)}</select></div>
      <div id="list">${listHtml()}</div></div>`;
  },

  playlist(id) {
    const p = lib.playlists.find((x) => x.id === id);
    if (!p) return missing();
    const list = p.songs.map(song).filter(Boolean);
    return split(list[0], p.title, [list[0]?.artist, count(list.length), length(list.reduce((a, s) => a + currentOf(s).duration, 0))].filter(Boolean).join(" · "),
      list.length ? html`${shuffleBtn(id)}${playBtn(list[0].id, id)}` : "",
      html`<button class="wide" data-act="pl-add" data-id="${id}">${icon("plus")}Songs hinzufügen</button>
        <ul class="rows">${list.map((s, i) => row(s, id, html`data-pl="${id}"`, i + 1))}</ul>`);
  },

  song(id) {
    const s = song(id);
    if (!s) return missing();
    const now = P.now(), v = (now?.song.id === id && now.version) || currentOf(s);
    return split(s, s.title, [s.artist, s.versions.length > 1 || v.label !== "Version 1" ? v.label : "", guest ? "" : day(s.created)].filter(Boolean).join(" · "),
      html`${guest ? guest.data.download && v.url ? html`<a class="icon" aria-label="Herunterladen" title="Herunterladen" href="${api.full(v.url)}&download=${encodeURIComponent(s.title + "." + v.ext)}">${icon("down")}</a>` : ""
        : html`<button class="icon ${s.fav ? "on" : ""}" data-act="fav" data-id="${id}" aria-pressed="${s.fav}" aria-label="Favorit, offline speichern">${icon("heart")}</button>`}${playBtn(id, "one")}`,
      html`<div style="margin-top:22px">${wave(s, v)}<div class="times num"><span>${time(v.duration)}</span></div></div>
      ${s.notes ? html`<section class="sec"><h2>Notizen</h2><p class="notes">${s.notes}</p></section>` : ""}
      <section class="sec"><h2>Kommentare</h2>${comments(s, v, !guest)}</section>
      ${guest ? "" : html`<section class="sec"><h2>Versionen</h2><label class="wide"><input class="sr" type="file" id="newver" data-id="${id}" accept="${up.ACCEPT}">${icon("plus")}Neue Version</label>
        <ul class="rows">${s.versions.map((x, i) => html`<li class="row"><button class="open nr" data-act="play-v" data-id="${id}" data-v="${x.id}"><span class="no num">${s.versions.length - i}</span><span style="min-width:0"><b class="cut">${x.label}</b><span class="sub num">${day(x.created)} · ${time(x.duration)} · ${mb(x.size)}</span></span>
          <span class="end">${x.id === s.current ? "Aktuell" : ""}</span></button><button class="icon" data-act="v-menu" data-id="${id}" data-v="${x.id}" aria-label="Mehr zu ${x.label}">${icon("more")}</button></li>`)}</ul>
        <p class="small muted" style="margin-top:10px">Teilen-Links spielen immer die aktuelle Version.</p></section>`}`);
  },

  hochladen: () => html`<div class="page">${up.view(usage())}</div>`,
  anmelden: () => "",

  einstellungen() {
    const GB = 1073741824, ios = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone, p = lib.plan ?? {}, on = api.loggedIn();
    const n = lib.songs.length, sec = (title, body) => html`<section class="sec"><h2>${title}</h2>${body}</section>`;
    return html`<div class="page"><div class="head"><h1>Einstellungen</h1></div>
      <section><h2>Songs</h2><p class="muted" style="margin:8px 0 12px">${p.boss ? `${mb(lib.used)} von 1024 MB belegt, ${count(n)}.` : `${n} von ${p.limit ?? 20} Songs.`}</p><div class="prog" style="--p:${Math.min(100, p.boss ? (lib.used / GB) * 100 : (n / (p.limit ?? 20)) * 100)}%"><i></i></div></section>
      ${p.boss ? "" : sec("Abo", aboHtml(p, on))}
      ${ios ? sec("Als App installieren", html`<p class="muted" style="margin-top:8px">In Safari unten auf Teilen tippen, dann auf „Zum Home-Bildschirm“.${on ? "" : " Das schützt auch deine Songs: Safari löscht sie sonst, wenn du die Seite länger nicht öffnest."}</p>`) : ""}
      ${on ? sec("Offline", html`<p class="muted" style="margin-top:8px">${offline.saved.size ? count(offline.saved.size) + " auf diesem Gerät gespeichert." : "Noch nichts gespeichert."} Favoriten lädt die App von selbst herunter.</p>`) : ""}
      ${sec("Konto", on ? html`<p class="muted" style="margin:8px 0 14px">${api.email()}</p><div class="row-btns"><button class="btn btn-ghost" data-act="logout">Abmelden</button>${p.boss ? "" : html`<button class="btn btn-danger" data-act="account-del">Konto löschen</button>`}</div>`
        : html`<p class="muted" style="margin:8px 0 14px">Ohne Konto liegen deine Songs nur auf diesem Gerät. Mit Konto hast du sie überall und kannst sie teilen.</p><div class="row-btns"><a class="btn btn-main" href="#/anmelden/neu">Konto erstellen</a><a class="btn btn-ghost" href="#/anmelden">Anmelden</a></div>`)}
      ${sec("Design", html`<div class="row-btns" style="margin-top:12px">${[["dark", "Dunkel"], ["light", "Hell"]].map(([k, t]) => html`<button class="btn btn-ghost" data-act="theme" data-t="${k}" aria-pressed="${NCTheme.get() === k}">${t}</button>`)}</div>`)}
      <nav class="legal-links" aria-label="Rechtliches">${LEGAL.map(([f, t]) => html`<a href="${f}.html">${t}</a>`)}</nav></div>`;
  },
};
const LEGAL = [["impressum", "Impressum"], ["datenschutz", "Datenschutz"], ["agb", "AGB"], ["widerruf", "Widerruf"], ["kuendigen", "Verträge hier kündigen"]];
const usage = () => lib.plan?.boss || !lib.plan ? "" : html`<p class="sub">${lib.songs.length} von ${lib.plan.limit} Songs${lib.plan.abo ? "" : html`, <a href="#/einstellungen">mehr Platz</a>`}</p>`;
function aboHtml(p, on) {
  const p1 = (t) => html`<p class="muted" style="margin:8px 0 14px">${t}</p>`;
  if (p.gift) return p1("Für dich ist das Abo kostenlos freigeschaltet.");
  if (p.abo) return html`${p1(`100 Songs sind freigeschaltet.${p.until ? (p.cancelled ? " Dein Abo endet am " : " Nächste Zahlung am ") + new Date(p.until * 1000).toLocaleDateString("de-DE") + "." : ""}`)}<button class="btn btn-ghost" data-act="abo-portal">Abo verwalten oder kündigen</button>`;
  const offer = p1("100 Songs statt 20, für 3,99 € im Monat. Jederzeit zum Ende des bezahlten Monats kündbar.");
  if (!on) return html`${offer}<p class="small muted">Dafür brauchst du ein Konto.</p>`;
  return html`${offer}${Date.now() - store.get("pay", 0) < 3600000 ? html`<p class="small" style="margin-bottom:12px">Schon bezahlt? Die Freischaltung dauert meist nur ein paar Sekunden.</p>` : ""}
    <div class="row-btns">${p.sale ? html`<button class="btn btn-main" data-act="abo-buy">Abo abschließen</button>` : html`<button class="btn btn-main" disabled>Bald verfügbar</button>`}<button class="btn btn-ghost" data-act="abo-key">Schlüssel einlösen</button></div>
    ${p.sale ? html`<p class="small muted" style="margin-top:10px">Es gelten die <a href="agb.html">AGB</a> und die <a href="widerruf.html">Widerrufsbelehrung</a>.</p>` : ""}`;
}
const count = (n) => n === 1 ? "1 Song" : n + " Songs";
const missing = () => loaded || guest ? html`<h1>Nicht gefunden</h1><p style="margin-top:16px"><a class="btn btn-ghost" href="${guest ? "#s=" + guest.token : "#/"}">Zurück</a></p>` : html`<p class="muted">Wird geladen</p>`;

function loginView(neu) {
  main.innerHTML = html`<div class="login"><div><h1>${neu ? "Konto erstellen" : "Anmelden"}</h1><p class="muted" style="margin-top:8px">${neu ? "Deine Songs auf Handy und PC, privat oder mit einem Link geteilt." : "Deine Songs, nur für dich und die Leute, mit denen du sie teilst."}</p></div>
    <form><label class="field"><span>E-Mail</span><input name="mail" type="email" autocomplete="username" required></label><label class="field"><span>Passwort${neu ? " (mindestens 8 Zeichen)" : ""}</span><input name="pass" type="password" autocomplete="${neu ? "new" : "current"}-password" ${neu ? "minlength=8" : ""} required></label>
      <p class="err" role="alert"></p><button class="btn btn-main">${neu ? "Konto erstellen" : "Anmelden"}</button></form>
    ${neu ? html`<p class="small muted">Mit dem Konto akzeptierst du die <a href="agb.html">AGB</a>. Wie wir mit deinen Daten umgehen, steht im <a href="datenschutz.html">Datenschutz</a>.</p>` : ""}
    <p class="small muted">${neu ? html`Schon dabei? <a href="#/anmelden">Anmelden</a>` : html`Noch kein Konto? <a href="#/anmelden/neu">Konto erstellen</a>`}</p></div>`;
  const f = $("form", main);
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = $("button", f); b.disabled = true; $(".err", f).textContent = "";
    try {
      await (neu ? api.signup : api.login)(f.mail.value.trim(), f.pass.value);
      P.stop(); lib = EMPTY; loaded = false;
      await reload(); location.hash = "#/"; render(); takeAlong();
    } catch (x) { $(".err", f).textContent = x.message; }
    b.disabled = false;
  };
}
// Songs, die ohne Konto auf diesem Gerät entstanden sind, ins Konto holen
async function takeAlong() {
  const n = await local.count();
  if (!n) return;
  form(n === 1 ? "Deinen Song mitnehmen?" : `Deine ${n} Songs mitnehmen?`, html`<p class="muted">Auf diesem Gerät ${n === 1 ? "liegt ein Song" : "liegen Songs"}, ${n === 1 ? "der" : "die"} noch nicht in deinem Konto ${n === 1 ? "ist" : "sind"}.</p><div class="prog"><i></i></div>`, "Ins Konto übernehmen", async () => {
    const bar = $("#sheet .prog");
    try {
      await local.moveTo(call, api.upload, (p) => bar?.style.setProperty("--p", p * 100 + "%"));
      toast("Alles ist jetzt in deinem Konto.");
    } finally { await reload(); render(); }
  });
}

function guestView(sub) {
  if (guest.data) return guest.data.songs.length === 1 ? pages.song(guest.data.songs[0].id) : sub ? pages.song(sub)
    : split(songs()[0], guest.data.title, count(songs().length), songs().length ? html`${shuffleBtn("all")}${playBtn(songs()[0].id, "all")}` : "", html`<ul class="rows" style="margin-top:14px">${songs().map((s, i) => row(s, "all", "", i + 1))}</ul>`);
  if (guest.need) return html`<div class="login"><h1>Passwort eingeben</h1><form id="unlock"><input name="pass" type="password" aria-label="Passwort" required autocomplete="off"><p class="err" role="alert">${guest.error}</p><button class="btn btn-main">Öffnen</button></form></div>`;
  return guest.error ? html`<div class="login"><h1>Das geht gerade nicht</h1><p class="muted">${guest.error}</p></div>` : html`<p class="muted">Wird geladen</p>`;
}
async function openGuest(password) {
  guest.password = password; guest.error = "";
  try { guest.data = await call("share_open", { token: guest.token, password }, true); guest.need = false; loadedAt = Date.now(); if (password) sessionStorage.setItem("tapes.pw." + guest.token, password); }
  catch (e) { guest.need = !!e.needPassword; guest.error = guest.need && !password ? "" : e.message; }
  render();
}

// ---------- Kopfzeile ----------
function bar(name, arg, out, sub) {
  const b = (act, ic, label, id = "", more = "") => html`<button class="icon sq" data-act="${act}" data-id="${id}" ${more} aria-label="${label}" title="${label}">${icon(ic)}</button>`;
  const back = (href, label) => html`<a class="icon sq" href="${href}" aria-label="${label}" title="${label}">${icon("back")}</a>`, brand = html`<a class="brand" href="${guest ? "#s=" + guest.token : "#/"}">iTape</a>`;
  const search = b("search", "search", "Suchen");
  let l = out ? back("#/", "Zurück") : brand, r = "";
  if (guest) { if (sub && guest.data?.songs.length > 1) l = back("#s=" + guest.token, "Zurück zu " + guest.data.title); }
  else if (!out) {
    if (name === "library") { l = html`${b("nav", "menu", "Menü")}${brand}`; r = html`${search}${api.loggedIn() ? "" : html`<a class="btn btn-ghost top" href="#/anmelden">Anmelden</a>`}<a class="icon sq" href="#/einstellungen" aria-label="Einstellungen" title="Einstellungen">${icon("set")}</a>`; }
    else l = back("#/", "Zurück zur Bibliothek");
    if ((name === "song" || name === "playlist") && (name === "song" ? song(arg) : pl(arg))) r = html`${b("share", "link", "Teilen", arg, html`data-kind="${name}"`)}${search}${b(name === "song" ? "menu" : "pl-menu", "more", "Mehr", arg, html`data-here="1"`)}`;
  }
  $("#bar").innerHTML = html`<div>${l}</div><div>${r}</div>`;
}

// ---------- Wegweiser ----------
let lastRoute = null;
function render() {
  if (location.hash === "#preis") { store.del("pay"); location.replace("#/einstellungen"); } // Bezahlseite abgebrochen
  const hash = location.hash.slice(1), share = hash.match(/^s=([\w-]+)(?:\/(.+))?$/);
  if (share && guest?.token !== share[1]) { P.stop(); guest = { token: share[1] }; setGuest(true); openGuest(sessionStorage.getItem("tapes.pw." + share[1]) ?? undefined); return; }
  if (!share && guest) { P.stop(); guest = null; setGuest(false); background(); }
  document.body.classList.toggle("guest", !!guest);
  const [, page = "", arg] = hash.split("/"), name = pages[page] ? page : "library", route = hash, out = !guest && name === "anmelden";
  if (out && api.loggedIn()) { location.hash = "#/"; return; }
  const a = document.activeElement;
  // Beim stillen Aktualisieren niemanden beim Tippen unterbrechen
  if (out && route === lastRoute) return;
  if (route === lastRoute && (main.contains(a) && a.matches("input:not([type=file]), textarea, select") && (a.value || a.id === "q") || name === "hochladen" && !out && !guest)) { if (a.id === "q") $("#list").innerHTML = listHtml(); return drawPlayer(); }
  bar(name, arg, out, share?.[2]);
  $("#add").hidden = !!guest || out || name !== "library";
  if (out) loginView(arg === "neu");
  else main.innerHTML = guest ? guestView(share[2]) : pages[name](arg);
  if (!guest && !out && name === "hochladen") up.mount();
  document.title = guest?.data?.title || (out ? "Anmelden" : ({ playlist: lib.playlists.find((p) => p.id === arg)?.title, song: song(arg)?.title }[name] ?? { library: "Bibliothek", songs: "Alle Songs", hochladen: "Hochladen", einstellungen: "Einstellungen" }[name] ?? "iTape"));
  if (route !== lastRoute) { if (lastRoute !== null) main.focus({ preventScroll: true }); scrollTo(0, 0); closeBig(); closeSheet(); }
  lastRoute = route;
  drawPlayer();
}

// ---------- Teilen ----------
const linkOf = (t) => location.href.split("#")[0] + "#s=" + t;
async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Link kopiert."); } catch { prompt("Link kopieren:", text); } }
function shareSheet(kind, id) {
  if (!api.loggedIn()) return menu("Zum Teilen brauchst du ein Konto", [{ label: "Konto erstellen", run: () => { location.hash = "#/anmelden/neu"; } }, { label: "Anmelden", run: () => { location.hash = "#/anmelden"; } }]);
  const title = kind === "song" ? song(id)?.title : lib.playlists.find((p) => p.id === id)?.title, list = lib.shares.filter((s) => s.target === id);
  const el = openSheet(html`<div class="stack"><h2>${title} teilen</h2>
    ${list.map((s) => html`<div class="share" data-id="${s.id}"><code class="cut">${s.active ? linkOf(s.token) : "Link ist ausgeschaltet"}</code>
      ${s.active ? html`<div class="row-btns">${navigator.share ? html`<button class="btn btn-main" data-do="send">${icon("share")}Senden</button>` : ""}<button class="btn ${navigator.share ? "btn-ghost" : "btn-main"}" data-do="copy">Link kopieren</button></div>` : ""}
      <label class="check"><input type="checkbox" data-do="active" ${s.active ? "checked" : ""}>Link eingeschaltet</label>
      <label class="check"><input type="checkbox" data-do="download" ${s.download ? "checked" : ""}>Download erlauben</label>
      <div class="row-btns"><button class="btn btn-ghost" data-do="pass">${s.locked ? "Passwort ändern" : "Passwort festlegen"}</button><button class="btn btn-danger" data-do="del">Löschen</button></div>
      <p class="small muted">${s.opens}-mal geöffnet${s.locked ? ", mit Passwort geschützt" : ""}</p></div>`)}
    <div class="share"><button class="btn ${list.length ? "btn-ghost" : "btn-main"}" data-do="new">${list.length ? "Weiteren Link erstellen" : "Link erstellen"}</button>
      <p class="small muted">Wer den Link hat, kann ohne Konto zuhören und kommentieren. Sonst ist nichts von dir sichtbar.</p></div></div>`);
  const again = () => shareSheet(kind, id);
  el.onclick = async (e) => {
    const b = e.target.closest("button[data-do]"), s = lib.shares.find((x) => x.id === b?.closest(".share").dataset.id), d = b?.dataset.do;
    if (!b) return;
    if (d === "copy") return copy(linkOf(s.token));
    if (d === "send") return navigator.share({ title, url: linkOf(s.token) }).catch(() => {});
    if (d === "pass") return form("Passwort für den Link", html`${field("Passwort", "p")}<p class="small muted">Leer lassen, um den Schutz zu entfernen.</p>`, "Speichern", async (f) => { await act("share_update", { id: s.id, password: f.get("p") }); setTimeout(again); });
    if (d === "del") return form("Link löschen?", html`<p class="muted">Er funktioniert dann für niemanden mehr.</p>`, "Löschen", async () => { await act("share_delete", { id: s.id }); setTimeout(again); }, true);
    b.disabled = true;
    try { await act("share_create", { kind, target: id }); again(); } catch (x) { toast(x.message); b.disabled = false; }
  };
  el.onchange = async (e) => { const d = e.target.dataset.do; if (!d) return; const on = e.target.checked; try { await act("share_update", { id: e.target.closest(".share").dataset.id, [d]: on }); } catch (x) { toast(x.message); } again(); };
}

// ---------- Aktionen ----------
const queueFor = (list, id) => {
  const ids = list === "lib" ? visible().map((s) => s.id) : list === "all" ? songs().map((s) => s.id) : list === "one" ? [id] : list === "loose" ? loose().map((s) => s.id) : lib.playlists.find((p) => p.id === list)?.songs ?? [id];
  return [ids.filter(song).map((x) => ({ song: x })), Math.max(0, ids.filter(song).indexOf(id))];
};
const pl = (id) => lib.playlists.find((p) => p.id === id);
const fav = (s) => tryAct("song_update", { id: s.id, fav: !s.fav }, s.fav ? "Kein Favorit mehr." : api.loggedIn() ? "Favorit. Wird für offline gespeichert." : "Favorit.");

async function leave() {
  P.stop(); api.logout(); store.del("lib"); store.del("pay"); lib = EMPTY; loaded = false;
  await offline.clear(); location.hash = "#/"; await reload(); render();
}

const actions = {
  async "abo-buy"(d, el) {
    el.disabled = true;
    try { const o = await api.checkout(); await call("plan_order", { id: o.id }); store.set("pay", Date.now()); location.href = o.url; } catch (e) { toast(e.message); }
    el.disabled = false;
  },
  "abo-key": () => form("Schlüssel einlösen", field("Schlüssel", "k", "", html`placeholder="IT-…" required`), "Freischalten", async (f) => { await act("plan_key", { key: f.get("k") }); toast("100 Songs sind freigeschaltet."); }),
  "abo-portal": () => call("plan_portal").then((d) => { location.href = d.url; }, (e) => toast(e.message)),
  "account-del": () => form("Konto löschen?", html`<p class="muted">Alle deine Songs, Playlists und Teilen-Links werden endgültig gelöscht.</p>`, "Endgültig löschen", async () => { await call("account_delete"); await leave(); toast("Dein Konto ist gelöscht."); }, true),
  toggle: P.toggle, next: P.next, prev: P.prev, big: openBig, small: closeBig,
  tab: (d) => setTab(d.tab), jump: (d) => P.jump(+d.i), unqueue: (d) => P.removeAt(+d.i),
  play(d, el) {
    if (P.now()?.song.id === d.id && d.list !== "one" && !el.matches(".playbtn, .go")) return openBig();
    P.play(...queueFor(d.list, d.id));
  },
  "play-v": (d) => { P.play([{ song: d.id, version: d.v }]); render(); },
  at(d, el) {
    const t = el.closest(".talk").dataset;
    if (P.now()?.version.id === t.version) P.seek(+d.at); else P.play([{ song: t.song, version: t.version }], 0, +d.at);
  },
  shuffle(d) {
    const [q] = queueFor(d.list);
    for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
    if (q.length) P.play(q);
  },
  search() { location.hash = "#/songs"; render(); $("#q").focus(); },
  theme(d) { NCTheme.set(d.t); render(); },
  nav: () => menu("iTape", [["Bibliothek", "#/"], ["Alle Songs", "#/songs"], ["Hochladen", "#/hochladen"], ["Einstellungen", "#/einstellungen"]].map(([label, h]) => ({ label, run: () => { up.into(null); location.hash = h; } }))),
  add: () => menu("Hinzufügen", [{ label: "Songs hochladen", run: () => { up.into(null); location.hash = "#/hochladen"; } }, { label: "Neue Playlist", run: () => actions["pl-new"]() }]),
  "fav-filter": () => { filter.fav = !filter.fav; render(); },
  fav: (d) => fav(song(d.id)),
  share: (d) => shareSheet(d.kind, d.id),
  "comment-del": (d) => form("Kommentar löschen?", "", "Löschen", () => act("comment_delete", { id: d.id }), true),
  logout: () => form("Abmelden?", html`<p class="muted">Offline gespeicherte Songs werden von diesem Gerät entfernt.</p>`, "Abmelden", async () => {
    await leave();
  }),

  menu(d) {
    const s = song(d.id), p = d.pl && pl(d.pl), i = p ? p.songs.indexOf(s.id) : -1;
    const move = (to) => { const l = [...p.songs]; l.splice(i, 1); if (to >= 0) l.splice(to, 0, s.id); tryAct("playlist_save", { id: p.id, title: p.title, songs: l }); };
    menu(s.title, [
      !d.here && { label: "Details und Versionen", run: () => { closeBig(); location.hash = "#/song/" + s.id; } },
      { label: "Als Nächstes spielen", run: () => { P.addNext({ song: s.id }); toast("Kommt als Nächstes."); } },
      { label: s.fav ? "Aus Favoriten entfernen" : "Favorit, offline speichern", run: () => fav(s) },
      { label: "Teilen", run: () => shareSheet("song", s.id) },
      { label: "Zu Playlist hinzufügen", run: () => addTo(s) },
      p && i > 0 && { label: "Nach oben", run: () => move(i - 1) }, p && i < p.songs.length - 1 && { label: "Nach unten", run: () => move(i + 1) },
      p && { label: "Aus Playlist entfernen", run: () => move(-1) },
      { label: "Angaben bearbeiten", run: () => edit(s) },
      { label: "Song löschen", bad: true, run: () => form(`„${s.title}“ löschen?`, html`<p class="muted">Alle Versionen, Kommentare und Teilen-Links werden endgültig gelöscht.</p>`, "Endgültig löschen", async () => { await act("song_delete", { id: s.id }); if (location.hash.includes(s.id)) location.hash = "#/"; }, true) },
    ]);
  },
  "v-menu"(d) {
    const s = song(d.id), v = s.versions.find((x) => x.id === d.v);
    menu(v.label, [
      v.id !== s.current && { label: "Als aktuelle Version nehmen", run: () => tryAct("version_update", { id: v.id, current: true }, "Das ist jetzt die aktuelle Version.") },
      { label: "Umbenennen", run: () => form("Version umbenennen", field("Name", "l", v.label), "Speichern", (f) => act("version_update", { id: v.id, label: f.get("l") })) },
      s.versions.length > 1 && { label: "Version löschen", bad: true, run: () => form(`„${v.label}“ löschen?`, html`<p class="muted">Die Datei und ihre Kommentare werden endgültig gelöscht.</p>`, "Endgültig löschen", () => act("version_delete", { id: v.id }), true) },
    ]);
  },
  "pl-new": () => form("Neue Playlist", field("Name", "t"), "Erstellen", async (f) => { const r = await act("playlist_save", { title: f.get("t"), songs: [] }); location.hash = "#/playlist/" + r.id; }),
  "pl-add"(d) {
    const p = pl(d.id);
    menu("Songs hinzufügen", [{ label: "Neue Songs hochladen", run: () => { up.into(p); location.hash = "#/hochladen"; } }, lib.songs.length && { label: "Aus der Bibliothek wählen", run: () => actions["pl-pick"](d) }]);
  },
  "pl-pick"(d) {
    const p = pl(d.id);
    form("Songs auswählen", html`<div>${lib.songs.map((s) => html`<label class="check"><input type="checkbox" name="s" value="${s.id}" ${p.songs.includes(s.id) ? "checked" : ""}><span class="cut">${s.title}</span></label>`)}</div>`, "Übernehmen", (f) => {
      const on = f.getAll("s"); return act("playlist_save", { id: p.id, title: p.title, songs: [...p.songs.filter((x) => on.includes(x)), ...on.filter((x) => !p.songs.includes(x))] });
    });
  },
  "pl-menu"(d) {
    const p = pl(d.id);
    menu(p.title, [
      !d.here && { label: "Teilen", run: () => shareSheet("playlist", p.id) },
      { label: "Umbenennen", run: () => form("Playlist umbenennen", field("Name", "t", p.title), "Speichern", (f) => act("playlist_save", { ...p, title: f.get("t") })) },
      { label: "Playlist löschen", bad: true, run: () => form(`„${p.title}“ löschen?`, html`<p class="muted">Die Songs bleiben in deiner Bibliothek.</p>`, "Löschen", async () => { await act("playlist_delete", { id: p.id }); location.hash = "#/"; }, true) },
    ]);
  },
};
function addTo(s) {
  menu("Zu Playlist hinzufügen", [...lib.playlists.map((p) => ({ label: p.title, run: () => tryAct("playlist_save", { ...p, songs: [...p.songs, s.id] }, "Hinzugefügt.") })),
    { label: "Neue Playlist", run: () => form("Neue Playlist", field("Name", "t"), "Erstellen", (f) => act("playlist_save", { title: f.get("t"), songs: [s.id] })) }]);
}
const edit = (s) => form("Angaben bearbeiten", html`${field("Titel", "title", s.title)}${field("Künstler", "artist", s.artist)}<label class="field"><span>Notizen (siehst nur du)</span><textarea name="notes">${s.notes}</textarea></label>
  <label class="field"><span>Neues Cover</span><input name="cover" type="file" accept="image/*"></label>`, "Speichern", async (f) => {
  const file = f.get("cover"), cover = file?.size ? await api.upload("cover", await up.coverJpg(file), "jpg") : undefined;
  await act("song_update", { id: s.id, title: f.get("title"), artist: f.get("artist"), notes: f.get("notes"), cover });
});

// ---------- Ereignisse ----------
document.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) actions[b.dataset.act]?.(b.dataset, b); });
document.addEventListener("submit", async (e) => {
  if (e.target.id === "unlock") { e.preventDefault(); return openGuest(e.target.pass.value); }
  const f = e.target.closest(".say");
  if (!f) return;
  e.preventDefault();
  const t = f.closest(".talk").dataset, at = P.now()?.version.id === t.version ? P.position() : 0, b = $("button", f), body = f.body.value;
  b.disabled = true;
  try {
    if (guest) { store.set("name", f.name.value); await call("share_comment", { token: guest.token, password: guest.password, song: t.song, name: f.name.value, body, at }, true); }
    else await call("comment_add", { version: t.version, body, at, name: song(t.song).artist });
    f.body.value = ""; f.body.blur(); document.activeElement?.blur();
    await reload(); render();
  } catch (x) { toast(x.message); }
  b.disabled = false;
});
main.addEventListener("input", (e) => {
  if (e.target.id === "q") { filter.q = e.target.value; $("#list").innerHTML = listHtml(); drawPlayer(); }
  if (e.target.id === "sort") { filter.sort = e.target.value; store.set("sort", filter.sort); $("#list").innerHTML = listHtml(); drawPlayer(); }
});
main.addEventListener("change", (e) => {
  if (e.target.id !== "newver" || !e.target.files[0]) return;
  const file = e.target.files[0], s = song(e.target.dataset.id), ready = up.prepare(file); ready.catch(() => {});
  e.target.value = "";
  form("Neue Version von „" + s.title + "“", html`${field("Name", "l", "Version " + (s.versions.length + 1))}<p class="small muted">${file.name}</p><div class="prog"><i></i></div>`, "Hochladen", async (f) => {
    const r = await ready, bar = $("#sheet .prog");
    const path = await api.upload("audio", r.blob, r.ext, (p) => bar?.style.setProperty("--p", p * 100 + "%"), { version: true });
    await act("version_add", { song: s.id, label: f.get("l"), path, size: r.blob.size, duration: r.duration, peaks: r.peaks });
    toast("Neue Version ist da.");
  });
});
// Dateien auf jede Seite ziehen
let drag = 0;
const files = (e) => !guest && e.dataTransfer?.types.includes("Files");
addEventListener("dragenter", (e) => { if (files(e)) { drag++; document.body.classList.add("dragging"); } });
addEventListener("dragleave", (e) => { if (files(e) && --drag <= 0) { drag = 0; document.body.classList.remove("dragging"); } });
addEventListener("dragover", (e) => { if (files(e)) e.preventDefault(); });
addEventListener("drop", (e) => { if (!files(e)) return; e.preventDefault(); drag = 0; document.body.classList.remove("dragging"); const l = [...e.dataTransfer.files]; if (!location.hash.startsWith("#/hochladen")) { up.into(pl(location.hash.match(/^#\/playlist\/(.+)/)?.[1]) ?? null); location.hash = "#/hochladen"; setTimeout(() => up.addFiles(l), 50); } else up.addFiles(l); });
addEventListener("keydown", (e) => { if (e.code === "Space" && !e.target.closest("input, textarea, select, button, a, label")) { e.preventDefault(); P.toggle(); } });

addEventListener("hashchange", render);
addEventListener("tapes-logout", () => { P.stop(); lib = EMPTY; loaded = false; location.hash = "#/anmelden"; toast("Bitte melde dich neu an."); });
for (const n of ["online", "offline"]) addEventListener(n, () => { if (n === "online" && (!guest || guest.data)) background(); else render(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && (Date.now() - loadedAt > 120000 || Date.now() - store.get("pay", 0) < 3600000) && (!guest || guest.data)) background(); });

// iPhone-Startbild: in der Größe dieses Geräts malen (statt 30 fertiger Bilder)
function splash() {
  if (!/iPhone|iPad/.test(navigator.userAgent)) return;
  const img = new Image(), r = devicePixelRatio, c = document.createElement("canvas");
  img.onload = () => {
    c.width = screen.width * r; c.height = screen.height * r; const g = c.getContext("2d"), s = 120 * r;
    g.fillStyle = "#191919"; g.fillRect(0, 0, c.width, c.height); g.beginPath(); g.roundRect((c.width - s) / 2, (c.height - s) / 2, s, s, s * 0.225); g.clip(); g.drawImage(img, (c.width - s) / 2, (c.height - s) / 2, s, s);
    const l = document.createElement("link"); l.rel = "apple-touch-startup-image"; l.href = c.toDataURL("image/png"); document.head.append(l);
  };
  img.src = "icon-512.png";
}

// ---------- Start ----------
P.setup({ lookup: song, refresh: reload, notify: drawPlayer, tick });
up.onDone(async (all, ids, target) => {
  await reload();
  const p = target && pl(target);
  if (p) await call("playlist_save", { id: p.id, title: p.title, songs: [...p.songs, ...ids] }).then(reload, (e) => toast(e.message));
  if (all && location.hash.startsWith("#/hochladen")) location.hash = p ? "#/playlist/" + p.id : "#/"; else render();
});
await offline.init().catch(() => {});
render();
if (!guest) background();
splash();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
