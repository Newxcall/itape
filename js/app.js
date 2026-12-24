// iTape – Seiten und Aktionen der App.
import * as api from "./api.js";
import * as P from "./player.js";
import * as offline from "./offline.js";
import * as up from "./upload.js";
import * as local from "./local.js";
import * as push from "./push.js";
import * as art from "./art.js";
import * as motion from "./motion.js";
import * as update from "./update.js";
import { cover, mosaic, setListSongs, picture, wave, comments, drawPlayer, openBig, closeBig, setTab, tick, sound, sections, abTap, nextRate, lyrics, parseLyrics, plainLyrics, toLrc, hasStamps, retime, setCurveTab, setHeart, setPebbleLookup, mute, abStart, rateText, comment, isPraise, isTask } from "./parts.js";
import { Zip, clean } from "./zip.js";
import * as qr from "./qr.js";
import * as bounce from "./bounce.js";
import * as pebble from "./pebble.js";
import * as party from "./party.js";
import * as find from "./search.js";
import { FEATURES } from "./features.js";
import { versionGroups, suffixOf } from "./names.js";
import { $, $$, html, icon, time, mb, store, toast, menu, form, field, openSheet, closeSheet } from "./util.js";

const { call } = api, main = $("#main");
const EMPTY = { songs: [], playlists: [], shares: [], saved: [], used: 0 };
const TAGS = ["Rap", "Pop", "R&B", "Elektronisch", "Lo-Fi", "Rock", "Akustisch", "Instrumental", "Demo", "Sonstiges"]; // gleiche Liste im Server
let lib = api.loggedIn() ? store.get("lib") ?? EMPTY : EMPTY;
let loaded = false, loadedAt = 0, filter = { q: "", sort: { neu: "datum-", alt: "datum" }[store.get("sort", "neu")] ?? store.get("sort"), show: "" }; // show = Stand oder „fav“
let guest = null; // geteilter Link: { token, password, data, error, need }
let away = null; // geteilter Link, aus dem noch Musik läuft, obwohl man schon woanders ist
const inApp = matchMedia("(display-mode: standalone)").matches || !!navigator.standalone;

const songs = () => guest ? guest.data?.songs ?? [] : lib.songs;
const song = (id) => songs().find((s) => s.id === id);
const publicSongs = new Map(), lists = {}; // Songs aus Discover und Profilen, dazu ihre Reihenfolge je Liste
// Für den Player: findet auch Songs, deren Seite gerade nicht offen ist
const lookup = (id) => song(id) ?? lib.songs.find((s) => s.id === id) ?? lib.others?.find((s) => s.id === id) ?? away?.data.songs.find((s) => s.id === id) ?? publicSongs.get(id) ?? party.song(id);
const currentOf = (s) => s.versions.find((v) => v.id === s.current) ?? s.versions[0];

// ---------- Daten ----------
async function openLink({ token, password }, refresh) {
  const d = await call("share_open", { token, password, refresh, more: true, votes: true, name: store.get("name", "") }, true);
  if (d.kind === "vote") { // zwei Versionen als A und B, für den Player als eigene kleine Songs
    d.songs = [];
    d.options = d.options.map((o) => {
      const id = `vote-${token}-${o.key}`, v = { id: id + "-v", label: "Version " + o.key, duration: o.duration, peaks: o.peaks, url: o.url, ext: o.ext };
      const s = { id, title: `${d.title} · ${o.key}`, artist: d.artist, coverUrl: d.coverUrl, versions: [v], current: v.id, comments: [], team: true, vote: true };
      publicSongs.set(id, s); return { ...o, song: s };
    });
    lists.vote = d.options.map((o) => o.song.id);
    return d;
  }
  for (const s of d.songs) {
    if (s.token) { s.link = { token: s.token }; publicSongs.set(s.id, s); } else s.link = { token, password };
    if (d.public && d.by) Object.assign(s, { by: d.by.name, slug: d.by.slug });
  }
  return d;
}
async function reload() {
  const was = P.now()?.song;
  curves.clear(); curveList = null; // Hörkurve beim nächsten Anzeigen frisch holen
  if (guest) {
    const g = guest; g.data = await openLink(g, true);
  } else {
    const mine = api.loggedIn();
    if (mine) await savedToAccount();
    const got = await call("library");
    if (!mine) got.saved = await savedHere();
    if (mine !== api.loggedIn()) return; // inzwischen an- oder abgemeldet
    for (const s of got.others ?? []) if (s.token) s.link = { token: s.token, password: pass(s.token) };
    lib = got; loaded = true; take("liked", lib.liked ?? []);
    if (mine) bounce.ready(); // PC-Programm: ab jetzt Exporte aus dem Bounce-Ordner annehmen
    lists.liked = [...lib.songs.filter((s) => s.fav).map((s) => s.id), ...lists.liked]; // Lieblingssongs: eigene Favoriten und was in Discover gefällt
    if (mine) store.set("lib", lib);
    if (lib.plan?.abo) store.del("pay");
    if (mine) {
      // Offline: Favoriten und ganze Playlists, die man dafür gewählt hat
      const want = new Map(), off = new Set(store.get("offlists", []));
      for (const s of lib.songs.filter((x) => x.fav)) want.set(currentOf(s).id, currentOf(s).url);
      for (const p of lib.playlists.filter((x) => off.has(x.id))) for (const id of p.songs) { const s = lookup(id), v = s && currentOf(s); if (v?.url) want.set(v.id, v.url); }
      offline.sync([...want].map(([id, url]) => ({ id, url: api.full(url) })), render);
    }
  }
  if (away && P.now()?.song.link?.token !== away.token) away = null;
  if (away) await openLink(away, true).then((d) => { away.data = d; }, (e) => { if (e.status) away = null; });
  if (was?.link && !P.now()) publicSongs.set(was.id, was); // gerade aus der Playlist genommen: läuft noch zu Ende
  const run = P.now()?.song, gone = () => publicSongs.delete(run.id);
  if (run?.link && publicSongs.get(run.id) === run) await openLink(run.link, true).then((d) => { const s = d.songs.find((x) => x.id === run.id); if (s) Object.assign(run, s); else gone(); }, (e) => { if (e.status === 404 || e.status === 401) gone(); });
  loadedAt = Date.now();
  P.cleanQueue(); drawPlayer();
}
const background = () => reload().then(render).catch((e) => { if (!e.offline) toast(e.message); });
// ---------- Geteilt: Links von anderen ----------
// Mit Konto merkt sie sich der Server, ohne Konto dieses Gerät.
const pass = (t) => sessionStorage.getItem("tapes.pw." + t) ?? store.get("pw", {})[t];
function setPass(t, p) { const all = store.get("pw", {}); if (p) all[t] = p; else { delete all[t]; sessionStorage.removeItem("tapes.pw." + t); } store.set("pw", all); }
async function savedHere() {
  const keep = store.get("saved", []);
  if (!keep.length) return [];
  const r = await call("shares_info", { tokens: keep.map((k) => k.token) }, true).catch(() => null);
  return r ? keep.flatMap((k) => { const c = r.saved.find((x) => x.token === k.token); return c ? [{ ...k, ...c }] : []; }) : keep;
}
async function savedToAccount() {
  for (const k of store.get("saved", []).reverse()) {
    try { await call("share_save", { token: k.token, password: pass(k.token) }); } catch (e) { if (!e.status || e.status >= 429) return; } // später noch einmal
    store.set("saved", store.get("saved", []).filter((x) => x.token !== k.token));
  }
}
const isSaved = (token = guest.token) => [...lib.saved ?? [], ...store.get("saved", [])].some((s) => s.token === token);
async function keep({ token, password, data } = guest) {
  const s = data.songs[0], k = { token, kind: data.kind, id: s?.id, title: data.title, artist: s?.artist ?? "", n: data.songs.length, coverUrl: s?.coverUrl };
  if (api.loggedIn()) await call("share_save", { token, password });
  else store.set("saved", [k, ...store.get("saved", []).filter((x) => x.token !== token)].slice(0, 300));
  if (password) setPass(token, password);
  if (!isSaved(token)) lib.saved = [k, ...lib.saved ?? []];
  render();
}
const savedTile = (s) => html`<li><a href="#s=${s.token}">${cover(s)}<b class="cut">${s.title || "Mit Passwort geschützt"}</b><span class="sub cut">${s.kind === "playlist" ? count(s.n ?? 0) : s.artist || "Song"}</span></a></li>`;

// Aktion ausführen, danach alles frisch holen
async function act(action, body) { const r = await call(action, body); await reload(); render(); return r; }
const tryAct = (action, body, msg) => act(action, body).then(() => msg && toast(msg), (e) => toast(e.message));

// ---------- Seiten ----------
const day = (t) => new Date(t * 1000).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: new Date(t * 1000).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
const length = (sec) => { const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60; return h ? `${h} Std. ${m} Min.` : m ? `${m} Min. ${Math.floor(sec % 60)} Sek.` : `${Math.floor(sec)} Sek.`; };
const listBtn = (s) => html`<button class="icon" data-act="to-list" data-id="${s.id}" aria-label="${s.title} zu Playlist hinzufügen" title="Zu Playlist hinzufügen">${icon("tolist")}</button>`;
// Offline gespeichert und geteilt als kleine Zeichen
const rowMarks = (s, here) => html`<span class="end">${here ? html`<span role="img" aria-label="Offline gespeichert" title="Offline gespeichert">${icon("down")}</span>` : ""}${!guest && lib.shares.some((x) => x.active && x.target === s.id) ? html`<span role="img" aria-label="Geteilt" title="Geteilt">${icon("globe")}</span>` : ""}</span>`;
// Zeile in einer Liste. Mit Nummer (in Playlists) steht vorn die Nummer, sonst das Cover.
const row = (s, list, extra = "", n = 0) => {
  const v = currentOf(s), here = offline.saved.has(v.id), theirs = (s.link || s.team) && !guest;
  return html`<li class="row ${!navigator.onLine && !here && (guest || api.loggedIn()) ? "off" : ""}" data-song="${s.id}"><button class="open ${n ? "nr" : ""}" data-act="play" data-id="${s.id}" data-list="${list}">${n ? html`<span class="no num">${n}</span>` : cover(s)}
    <span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut num">${[n && !theirs ? "" : s.artist || s.by, !theirs && !guest && (s.versions.length > 1 || v.label !== "Version 1") ? v.label : "", v.duration ? time(v.duration) : ""].filter(Boolean).join(" · ")}</span></span>
    ${rowMarks(s, here)}</button>
    ${guest ? html`${mine() ? "" : listBtn(s)}<a class="icon" href="#s=${guest.token}/${s.id}" aria-label="${s.title} öffnen"><svg style="transform:scaleX(-1)"><use href="#i-back"/></svg></a>`
      : html`<button class="icon" data-act="menu" data-id="${s.id}" ${extra} aria-label="Mehr zu ${s.title}">${icon("more")}</button>`}</li>${guest || theirs ? "" : olderRow(s, list)}`;
};
// Unter einem Song mit mehreren Versionen: „↳ Version 1–7“ zum Aufklappen
const rowVers = new Set();
function olderRow(s, list) {
  const cur = currentOf(s), rest = s.versions.filter((x) => x !== cur);
  if (!rest.length) return "";
  const nr = rest.map((x) => s.versions.length - s.versions.indexOf(x)), lo = Math.min(...nr), hi = Math.max(...nr);
  const label = rest.length === 1 ? "Version " + lo : hi - lo + 1 === rest.length ? `Version ${lo}–${hi}` : rest.length + " weitere Versionen";
  const key = list + ":" + s.id;
  return html`<li class="vline"><details data-rv="${key}" ${rowVers.has(key) ? "open" : ""}><summary><span aria-hidden="true">↳</span> ${label}</summary><ul class="rows">${rest.map((x) => vrow(s, x))}</ul></details></li>`;
}
// Aufbau von Playlist und Song: links das Cover, rechts Titel, Abspielknopf und Inhalt
const split = (art, title, sub, buttons, body) => html`<div class="split"><div class="art">${art}</div><div class="side"><div class="song-info"><div style="min-width:0"><h1>${title}</h1><p class="sub">${sub}</p></div><div class="acts">${buttons}</div></div>${body}</div></div>`;
const playBtn = (id, list) => html`<button class="playbtn" data-act="play" data-id="${id}" data-list="${list}" aria-label="Abspielen">${icon("play")}</button>`;
const shuffleBtn = (list) => html`<button class="icon" data-act="shuffle" data-list="${list}" aria-label="Zufällig abspielen">${icon("shuffle")}</button>`;

// ---------- Stand eines Songs, von „Idee“ bis „Fertig“ ----------
const STAGES = [["idee", "Idee"], ["demo", "Demo"], ["mix", "Mix"], ["master", "Master"], ["fertig", "Fertig"]]; // gleiche Liste im Server
const stageOf = (s) => s.stage ?? store.get("stage", {})[s.id] ?? "";
const stageName = (s) => STAGES.find(([k]) => k === stageOf(s))?.[1] ?? "";
const NO_STAGE = "Kein Stand";
// Die Auswahl des Geräts liegt unsichtbar über dem Text: ein Tipp öffnet sie
const stageSelect = (s) => html`<label class="stage" data-k="${stageOf(s)}" title="Stand"><span>${stageName(s) || NO_STAGE}</span><select data-stage="${s.id}" aria-label="Stand von ${s.title}">${[["", NO_STAGE], ...STAGES].map(([k, t]) => html`<option value="${k}" ${k === stageOf(s) ? "selected" : ""}>${t}</option>`)}</select></label>`;
// Gilt sofort, gespeichert wird im Hintergrund. Kennt der Server den Stand noch nicht, merkt ihn sich dieses Gerät.
async function setStage(id, to) {
  const s = song(id), was = s.stage;
  if (was === undefined) return store.set("stage", { ...store.get("stage", {}), [id]: to });
  s.stage = to;
  try { await call("song_update", { id, stage: to }); if (api.loggedIn()) store.set("lib", lib); } catch (e) { (song(id) ?? s).stage = was; toast(e.message); if (document.activeElement?.dataset.stage) document.activeElement.blur(); render(); } // ein Feld mit Fokus würde das Neuzeichnen aufhalten
}

// ---------- Alle Songs ----------
const changed = (s) => Math.max(s.created, ...s.versions.map((v) => v.created));
const near = (t) => { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t * 1000).setHours(0, 0, 0, 0)) / 864e5); return d <= 0 ? "Heute" : d === 1 ? "Gestern" : day(t); };
const SORT = { titel: (s) => s.title, kuenstler: (s) => s.artist, stand: (s) => STAGES.findIndex(([k]) => k === stageOf(s)) + 1, tonart: (s) => currentOf(s).tone, tempo: (s) => currentOf(s).bpm, datum: changed, dauer: (s) => currentOf(s).duration };
function visible() {
  const q = filter.q.trim().toLowerCase(), [by, down] = filter.sort.split("-"), val = SORT[by] ?? changed, dir = down === undefined ? 1 : -1;
  const l = lib.songs.filter((s) => (!filter.show || (filter.show === "fav" ? s.fav : stageOf(s) === filter.show)) && (!q || (s.title + " " + s.artist).toLowerCase().includes(q)));
  // Songs ohne Angabe stehen immer hinten
  return l.map((s) => [val(s) || "", s]).sort(([a], [b]) => (a === "") - (b === "") || dir * (typeof a === "string" ? a.localeCompare(b, "de") : a - b)).map(([, s]) => s);
}
// Format eines Songs, bei verlustbehafteten mit Bitrate
const kind = (v) => v.ext.toUpperCase() + (/flac|wav/.test(v.ext) || !v.duration ? "" : ` ${Math.round(v.size / 1000 / v.duration) * 8} kbit/s`);
// ---------- Zuhörer ----------
const heard = () => (lib.plays ?? []).filter((p) => song(p.song));
const plays = (id) => heard().filter((p) => p.song === id).reduce((a, p) => a + p.n, 0);
const times = (n) => n + "-mal";
const ago = (t) => { const m = Math.max(0, Math.floor((Date.now() / 1000 - t) / 60)); return m < 2 ? "gerade eben" : m < 60 ? `vor ${m} Min.` : m < 1440 ? `vor ${Math.floor(m / 60)} Std.` : m < 2880 ? "gestern" : "am " + day(t); };
const people = (list) => html`<ul class="rows">${list.map((p) => { const s = song(p.song); return html`<li class="row"><a class="open" href="#/song/${s.id}">${cover(s)}<span style="min-width:0"><b class="cut">${p.name || "Ohne Namen"}</b><span class="sub cut">${s.title}, ${ago(p.last)}</span></span><span class="end num">${times(p.n)}</span></a></li>`; })}</ul>`;
const bell = () => push.state() === "aus" ? html`<p style="margin-top:14px"><button class="btn btn-ghost" data-act="push">${icon("bell")}Mitteilung bekommen, wenn jemand zuhört</button></p>` : "";

// Am PC eine Tabelle, am Handy Zeilen mit dem Stand am Ende
const songRow = (s) => {
  const v = currentOf(s), here = offline.saved.has(v.id), bpm = v.bpm ? Math.round(v.bpm) : "", more = { tonart: v.tone, tempo: bpm && bpm + " BPM" }[filter.sort.split("-")[0]]; // am Handy steht dabei, wonach sortiert ist
  return html`<li class="row song ${!navigator.onLine && !here && api.loggedIn() ? "off" : ""}" data-song="${s.id}"><button class="open" data-act="play" data-id="${s.id}" data-list="lib">${cover(s)}
    <span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut num">${[s.artist, s.versions.length > 1 || v.label !== "Version 1" ? v.label : ""].filter(Boolean).join(" · ")}<span class="slim-only">${[more, v.duration && time(v.duration)].filter(Boolean).map((x) => " · " + x)}</span></span></span>
    ${rowMarks(s, here)}<span class="col num">${v.tone || ""}</span><span class="col num">${bpm}</span><span class="col">${near(changed(s))}</span><span class="col num">${v.duration ? time(v.duration) : ""}</span></button>
    ${stageSelect(s)}<button class="icon" data-act="menu" data-id="${s.id}" aria-label="Mehr zu ${s.title}">${icon("more")}</button></li>${olderRow(s, "lib")}`;
};
const sortBtn = (k, t) => { const [by, down] = filter.sort.split("-"), on = by === k; return html`<button data-act="sort" data-k="${k}" aria-pressed="${on}" aria-label="Nach ${t === "BPM" ? "Tempo" : t === "Geändert" ? "Datum" : t} sortieren">${t}${on ? html`<i aria-hidden="true">${down === undefined ? "↑" : "↓"}</i>` : ""}</button>`; };
const listHtml = () => {
  const l = visible();
  return l.length ? html`<div class="thead"><span>${sortBtn("titel", "Titel")}${sortBtn("kuenstler", "Künstler")}</span>${[["stand", "Stand"], ["tonart", "Tonart"], ["tempo", "BPM"], ["datum", "Geändert"], ["dauer", "Dauer"]].map(([k, t]) => sortBtn(k, t))}</div><ul class="rows">${l.map(songRow)}</ul>`
    : html`<p class="muted">${filter.q ? "Kein Song passt zur Suche." : filter.show === "fav" ? "Noch keine Favoriten. Tippe bei einem Song auf die drei Punkte." : "Gerade hat kein Song diesen Stand."}</p>`;
};
const chipsHtml = () => {
  const n = (f) => lib.songs.filter(f).length, l = [...STAGES.map(([k, t]) => [k, t, n((s) => stageOf(s) === k)]), ["fav", "Favoriten", n((s) => s.fav)]].filter(([k, , c]) => c || k === filter.show);
  return l.length ? html`<div class="chips" role="group" aria-label="Anzeigen">${[["", "Alle", lib.songs.length], ...l].map(([k, t, c]) => html`<button data-act="show" data-k="${k}" aria-pressed="${filter.show === k}">${t} <span class="num">${c}</span></button>`)}</div>` : "";
};
function drawList() { $("#chips").innerHTML = chipsHtml(); $("#list").innerHTML = listHtml(); drawPlayer(); }

// ---------- Rückmeldungen: Aufgaben, Zuhörer und Hörkurven als Reiter ----------
const FEED = [["aufgaben", "Aufgaben"], ["zuhoerer", "Zuhörer"], ["hoerkurven", "Hörkurven"]];
const openTasks = () => lib.songs.reduce((a, s) => a + s.comments.filter(isTask).length, 0);
const feedTabs = (now) => html`<div class="head feed-head"><h1>Rückmeldungen</h1></div>${api.loggedIn() ? html`<nav class="seg feed-seg" aria-label="Rückmeldungen">${FEED.map(([k, t]) => html`<a href="#/${k}" ${k === now ? html`aria-current="page"` : ""}>${t}</a>`)}</nav>` : ""}`;

// ---------- Discover und Profile ----------
let found = null, person = null, wanted = ""; // Inhalt von Discover, zuletzt geöffnetes Profil, Suche
const tabs = (now) => html`<nav class="tabs" aria-label="Bereiche">${[["library", "Bibliothek", "#/"], ["discover", "Discover", "#/discover"]].map(([k, t, h]) => html`<a href="${h}" ${k === now ? html`aria-current="page"` : ""}>${t}</a>`)}</nav>`;
function take(list, all) {
  for (const s of all) { s.link = { token: s.token }; publicSongs.set(s.id, s); }
  lists[list] = all.map((s) => s.id);
}
let genre = "";
async function loadDiscover() {
  const q = wanted, t = genre, d = await call("discover", { q, tag: t }, true).catch((e) => ({ error: e.message, songs: [], top: [], people: [] }));
  if (!q && !t && api.loggedIn() && lib.follows?.length) d.feed = (await call("feed").catch(() => ({ songs: [] }))).songs;
  if (q !== wanted || t !== genre) return;
  take("top", d.top); take("public", d.songs); take("feed", d.feed ?? []); found = d;
  if ($("#found")) { $("#found").innerHTML = foundHtml(); drawPlayer(); motion.list($("#found")); }
}
async function loadPerson(slug) {
  const d = await call("profile", { slug, visit: slug !== lib.profile?.slug && person?.slug !== slug }, true).catch((e) => ({ error: e.message, slug, songs: [] }));
  take("person", d.songs); person = d;
  if (location.hash.startsWith("#/profil")) render();
}
const pubRow = (s, list) => html`<li class="row" data-song="${s.id}"><button class="open" data-act="play" data-id="${s.id}" data-list="${list}">${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut num">${[list === "person" ? time(currentOf(s).duration) : s.by, s.tag, s.plays ? times(s.plays) + " gehört" : ""].filter(Boolean).join(" · ")}</span></span></button>
  ${listBtn(s)}<button class="icon" data-act="pub-menu" data-id="${s.id}" aria-label="Mehr zu ${s.title}">${icon("more")}</button></li>`;
const face = (p) => html`<span class="cover face"><img src="${p.picUrl ? api.full(p.picUrl) : art.url(art.of(p.slug))}" alt=""></span>`;
function foundHtml() {
  const d = found, block = (title, list, l) => html`<section><div class="sec-head"><h2>${title}</h2><div>${shuffleBtn(list)}${playBtn(l[0].id, list)}</div></div><ul class="rows">${l.map((s) => pubRow(s, list))}</ul></section>`;
  if (!d) return html`<p class="muted">Wird geladen</p>`;
  if (d.error) return html`<p class="muted">${d.error}</p>`;
  const chips = d.tags?.length ? html`<div class="chips" role="group" aria-label="Genre">${["", ...d.tags].map((t) => html`<button data-act="genre" data-t="${t}" aria-pressed="${t === genre}">${t || "Alle"}</button>`)}</div>` : "";
  if (!d.songs.length && !d.people.length) return html`${chips}<p class="muted">${wanted || genre ? "Nichts gefunden." : "Hier ist noch nichts. Veröffentliche den ersten Song."}</p>`;
  // „Beliebt“ lohnt sich erst, wenn es nicht dieselben Songs sind wie unter „Neu“
  return html`${chips}${d.feed?.length ? block("Von Profilen, denen du folgst", "feed", d.feed) : ""}${d.people.length ? html`<section><h2>Profile</h2><ul class="tiles faces">${d.people.map((p) => html`<li><a href="#/profil/${p.slug}">${face(p)}<b class="cut">${p.name}</b><span class="sub cut">${count(p.n)}</span></a></li>`)}</ul></section>` : ""}
    ${d.top.length && d.songs.length > 8 ? block("Beliebt", "top", d.top) : ""}${d.songs.length ? block(wanted ? "Songs" : "Neu", "public", d.songs) : ""}`;
}
// ---------- Statistik ----------
let stats = null, span = store.get("span", 30);
async function loadStats() {
  stats = await call("stats").catch((e) => ({ error: e.message, days: [], hours: [] }));
  if ($("#mystats")) $("#mystats").innerHTML = statLine();
  if (location.hash === "#/statistik") render();
}
const sum = (k, from, to, id) => stats.days.reduce((a, x) => a + (x.k === k && x.d >= from && x.d < to && (!id || x.song === id) ? x.n : 0), 0);
const heardTimes = (n) => n === 1 ? "1 Wiedergabe" : n + " Wiedergaben";
const statLine = () => !stats || stats.error ? "" : html`<a class="wide between" href="#/statistik"><span>Deine Statistik</span><span class="sub num">${heardTimes(sum("play", 0, 30))} in 30 Tagen</span></a>`;
const dayName = (d, o = { weekday: "short", day: "numeric", month: "short" }) => new Date(Date.now() - d * 86400000).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin", ...o });
// Ein Satz pro Erkenntnis, und nur, wenn genug Zahlen da sind
function insights(top) {
  const out = [], now = sum("play", 0, span), old = sum("play", span, span * 2), hour = (a, b) => stats.hours.reduce((x, h) => x + (h.h >= a && h.h < b ? h.n : 0), 0);
  if (old >= 5) { const p = Math.round((now / old - 1) * 100); out.push(p ? `${Math.abs(p)} % ${p > 0 ? "mehr" : "weniger"} Wiedergaben als in den ${span} Tagen davor.` : `Genauso viele Wiedergaben wie in den ${span} Tagen davor.`); }
  if (now >= 5 && top.length > 1) out.push(`„${top[0].s.title}“ läuft am besten: ${Math.round((top[0].n / now) * 100)} % aller Wiedergaben.`);
  const parts = [["nachts", hour(0, 6)], ["morgens", hour(6, 11)], ["mittags", hour(11, 14)], ["nachmittags", hour(14, 18)], ["abends", hour(18, 24)]].sort((a, b) => b[1] - a[1]), all = hour(0, 24);
  if (all >= 20 && parts[0][1] > parts[1][1]) out.push(`Am meisten wird ${parts[0][0]} gehört.`);
  return out;
}
function chart() {
  const l = Array.from({ length: span }, (_, i) => { const d = span - 1 - i; return { d, n: sum("play", d, d + 1) }; }), max = Math.max(...l.map((x) => x.n), 1);
  return html`<figure class="chart"><figcaption class="sec-head"><h2>Wiedergaben pro Tag</h2><span class="sub num" id="point" data-top="${"Höchster Tag: " + Math.max(...l.map((x) => x.n))}">${"Höchster Tag: " + Math.max(...l.map((x) => x.n))}</span></figcaption>
    <ol style="--n:${span}">${l.map((x) => html`<li data-point="${dayName(x.d)}: ${x.n}"><i style="height:${(x.n / max) * 100}%"></i><span class="sr">${dayName(x.d)}: ${x.n}</span></li>`)}</ol>
    <div class="times num" aria-hidden="true"><span>${dayName(span - 1, { day: "numeric", month: "short" })}</span><span>Heute</span></div></figure>`;
}

const isPublic = (id) => lib.shares.some((s) => s.public && s.target === id);
const tagField = (v = "") => html`<label class="field"><span>Genre in Discover (freiwillig)</span><select name="tag"><option value="">Kein Genre</option>${TAGS.map((t) => html`<option ${t === v ? "selected" : ""}>${t}</option>`)}</select></label>`;
const needAccount = (title) => menu(title, [{ label: "Konto erstellen", run: () => { location.hash = "#/anmelden/neu"; } }, { label: "Anmelden", run: () => { location.hash = "#/anmelden"; } }]);
function publish(ids) {
  if (!api.loggedIn()) return needAccount("Dafür brauchst du ein Konto");
  if (!lib.profile) { location.hash = "#/profil"; return toast("Erstelle zuerst dein Profil."); }
  const one = ids.length === 1;
  form(one ? `„${song(ids[0]).title}“ veröffentlichen?` : `${ids.length} Songs veröffentlichen?`, html`<p class="muted">Alle können ${one ? "den Song" : "die Songs"} dann in Discover und auf deinem Profil hören und kommentieren. Deine eigenen Kommentare sind dort auch sichtbar, deine Notizen nicht.</p>
    ${tagField(one ? song(ids[0]).tag : "")}<label class="check"><input type="checkbox" required>Ich habe die Rechte an Musik und Bild</label>`, "Veröffentlichen", async (f) => {
    for (const id of ids) await call("publish", { id, on: true, tag: f.get("tag") });
    await reload(); await loadPerson(lib.profile.slug); render(); toast(one ? "Der Song ist jetzt in Discover." : "Die Songs sind jetzt in Discover.");
  });
}
async function unpublish(id) {
  try { await act("publish", { id, on: false }); await loadPerson(lib.profile.slug); if (found) await loadDiscover(); toast("Der Song ist wieder privat."); } catch (e) { toast(e.message); }
}
const report = (what, title) => form(`„${title}“ melden`, html`<label class="field"><span>Worum geht es?</span><textarea name="body" required maxlength="1000" placeholder="Zum Beispiel: Das ist mein Song."></textarea></label>${field("Deine E-Mail für Rückfragen (freiwillig)", "mail", "", html`type="email"`)}`, "Melden", async (f) => {
  await call("report", { ...what, body: f.get("body"), mail: f.get("mail") }, true); toast("Danke, wir sehen uns das an.");
});

const HOME = 20; // so viele Songs zeigt die Startseite
const newest = () => [...lib.songs].sort((a, b) => b.created - a.created);
// Werbefläche auf der Startseite: Neuigkeiten, letzte Reaktion, neuester Song. Rutscht von selbst weiter.
let news = [], slide = 0, held = false;
function promo() {
  const top = newest()[0], said = lib.songs.flatMap((s) => s.comments.filter((c) => !c.owner).map((c) => ({ s, at: c.created, text: `${c.name}: „${c.body}“` })));
  const last = [...said, ...heard().map((p) => ({ s: song(p.song), at: p.last, text: `${p.name || "Jemand"} hat „${song(p.song).title}“ gehört` }))].sort((a, b) => b.at - a.at)[0];
  const l = [update.ready() && { label: "Update verfügbar", text: `iTape ${update.state.next} ist da`, pic: art.url(2), act: "update" }, news.length && { label: `Neu in iTape ${update.state.now}`.trim(), text: news[0], pic: art.url(8), act: "news" },
    last && { label: "Letzte Reaktion, " + ago(last.at), text: last.text, pic: picture(last.s), id: last.s.id },
    top && { label: "Neuester Song", text: top.title, pic: picture(top), id: top.id }].filter(Boolean);
  return !l.length ? "" : html`<section class="promo" aria-label="Neuigkeiten"><div class="slides">${l.map((x) => { const body = html`<img src="${x.pic}" alt=""><span>${x.label}</span><b>${x.text}</b>`; return x.act ? html`<button data-act="${x.act}">${body}</button>` : html`<a href="#/song/${x.id}">${body}</a>`; })}</div>
    ${l.length > 1 ? html`<div class="pips">${l.map((x, i) => html`<button data-act="slide" data-i="${i}" aria-label="${x.label}"></button>`)}</div>` : ""}</section>`;
}
const still = matchMedia("(prefers-reduced-motion: reduce)");
const slideTo = (i, smooth = true) => { const e = $(".slides"); e?.scrollTo({ left: i * e.clientWidth, behavior: smooth && !still.matches ? "smooth" : "instant" }); };
const pips = () => document.querySelectorAll(".pips button").forEach((b, i) => b.toggleAttribute("aria-current", i === slide));
function mountPromo() {
  const e = $(".slides");
  if (!e) return;
  slide = Math.min(slide, e.children.length - 1); slideTo(slide, false); pips();
  e.onscroll = () => { const i = Math.round(e.scrollLeft / e.clientWidth); if (i !== slide) { slide = i; pips(); } };
  e.onpointerdown = () => { held = true; }; // wer selbst wischt, wird nicht weitergeschoben
}
setInterval(() => {
  const e = $(".slides");
  if (e && e.children.length > 1 && !held && !document.hidden && !$("dialog[open]") && !e.parentElement.matches(":hover, :focus-within")) slideTo((slide + 1) % e.children.length);
}, 6000);
// Zuletzt gehörte Songs als breite Kacheln, ein Tipp spielt weiter
function quick() {
  const l = lists.recent = store.get("recent", []).map((x) => lookup(x.id)?.id).filter(Boolean);
  return l.length ? html`<section><div class="sec-head"><h2>Weiterhören</h2><a class="sub more-link" href="#/verlauf">Zuletzt gehört</a></div><ul class="quick">${l.slice(0, 6).map((id) => { const s = lookup(id); return html`<li class="row" data-song="${id}"><button class="open" data-act="play" data-id="${id}" data-list="recent">${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut">${s.artist || s.by}</span></span></button></li>`; })}</ul></section>` : "";
}
fetch("neuigkeiten.txt").then((r) => r.ok ? r.text() : "").then((t) => { news = t.split("\n").map((x) => x.replace(/^- /, "").trim()).filter(Boolean); if (!guest && $(".home")) render(); }).catch(() => {});
// Songseite: Kommentare, Songtext, Hörkurve und Versionen als Reiter
let songTab = "talk";
function songTabs(s, v) {
  const own = !guest, talk = s.comments.filter((c) => c.version === v.id).length, id = s.id;
  if (wantCurve === id) { wantCurve = null; songTab = "curve"; }
  const l = [["talk", "Kommentare", talk, () => comments(s, v, own)],
    (own || s.lyrics) && ["text", "Songtext", 0, () => s.lyrics ? html`${lyrics(s, v)}${own ? html`<p class="row-btns" style="margin-top:16px">${hasStamps(s.lyrics) ? "" : html`<button class="btn btn-ghost" data-act="lyr-sync" data-id="${id}">Mit dem Song synchronisieren</button>`}<button class="btn btn-ghost" data-act="lyr-edit" data-id="${id}">Songtext bearbeiten</button></p>` : ""}`
      : html`<p class="muted">Noch kein Songtext. Er kann beim Abspielen Zeile für Zeile mitlaufen.</p><p style="margin-top:14px"><button class="btn btn-ghost" data-act="lyr-add" data-id="${id}">Songtext hinzufügen</button></p>`],
    own && api.loggedIn() && ["curve", "Hörer", 0, () => html`${curveHtml(s, v)}${plays(id) ? html`<div class="sec-head" style="margin:28px 0 6px"><h2>Wer zugehört hat</h2><span class="sub num">${times(plays(id))} gehört</span></div><ul class="rows">${heard().filter((p) => p.song === id).map((p) => html`<li class="who"><span style="min-width:0"><b class="cut">${p.name || "Ohne Namen"}</b><span class="sub">zuletzt ${ago(p.last)}</span></span><span class="num">${times(p.n)}</span></li>`)}</ul>` : ""}`],
    own && ["vers", "Versionen", s.versions.length > 1 ? s.versions.length : 0, () => versionsHtml(s)]].filter(Boolean);
  const now = l.some(([k]) => k === songTab) ? songTab : "talk";
  return html`<div class="seg song-seg" role="tablist" aria-label="Zum Song">${l.map(([k, t, n]) => html`<button role="tab" data-act="song-tab" data-tab="${k}" aria-selected="${k === now}">${t}${n ? html` <span class="num">${n}</span>` : ""}</button>`)}</div>
    ${l.map(([k, , , body]) => html`<div class="pane" role="tabpanel" data-pane="${k}" ${k === now ? "" : "hidden"}>${body()}</div>`)}`;
}
const pages = {
  library() {
    if (!lib.songs.length && !lib.playlists.length && !lib.saved?.length && !lib.liked?.length) return loaded ? html`<div class="page">${tabs("library")}</div><div class="blank"><span class="disc" aria-hidden="true"></span><h1>Noch keine Songs</h1><p class="muted">${api.loggedIn() ? "Lade deinen ersten Song hoch. Am PC kannst du ihn einfach ins Fenster ziehen." : "Leg einfach los: 20 Songs gehen ohne Konto. Sie liegen dann nur auf diesem Gerät."}</p>
      <p style="margin-top:14px"><a class="btn btn-main" href="#/hochladen">Songs hochladen</a></p>${api.loggedIn() ? "" : html`<p><a class="btn btn-ghost" href="#/anmelden">Ich habe schon ein Konto</a></p>`}</div>` : html`<p class="muted blank">Wird geladen</p>`;
    // Zuerst die eigene Musik: Weiterhören, Playlists, Projekte, Geteiltes, dann die neuesten Songs.
    const l = newest();
    return html`<div class="page home"><h1 class="sr">Bibliothek</h1>${tabs("library")}${promo()}${quick()}
      ${lib.songs.length || lib.liked?.length || lib.playlists.some((p) => !KIND[p.kind]) ? html`<section><h2>Playlists</h2><ul class="tiles">${lib.songs.length || lib.liked?.length ? likesTile() : ""}${lib.playlists.filter((p) => !KIND[p.kind]).map((p) => html`<li><a href="#/playlist/${p.id}">${mosaic(p)}<b class="cut">${p.title}</b><span class="sub cut">${count(p.songs.length)}</span></a></li>`)}</ul></section>` : ""}
      ${projects().length ? html`<section><h2>Projekte</h2><ul class="tiles">${projects().map((p) => html`<li><a href="#/playlist/${p.id}">${mosaic(p)}<b class="cut">${p.title}</b><span class="sub cut">${[KIND[p.kind], p.release ? relText(p.release) : count(p.songs.length)].join(" · ")}</span></a></li>`)}</ul></section>` : ""}
      ${lib.saved?.length ? html`<section><h2>Geteilt</h2><ul class="tiles">${lib.saved.map(savedTile)}</ul></section>` : ""}
      ${curveCard()}
      ${l.length ? html`<section><div class="sec-head"><h2>Songs</h2><div>${shuffleBtn("new")}${playBtn(l[0].id, "new")}</div></div>${mergeHint()}<ul class="rows">${l.slice(0, HOME).map((s) => row(s, "new"))}</ul>
        <a class="wide" href="#/songs">${l.length > HOME ? `Alle ${l.length} Songs` : "Alle Songs"}</a></section>` : ""}</div>`;
  },

  discover: () => html`<div class="page home"><h1 class="sr">Discover</h1>${tabs("discover")}
    <div class="filter"><input id="dq" type="search" placeholder="Suchen" aria-label="Suchen" value="${wanted}" autocomplete="off"><a class="btn btn-ghost" href="#/profil">${lib.profile ? "Mein Profil" : "Profil erstellen"}</a></div><div id="mystats">${lib.profile ? statLine() : ""}</div><div id="found" class="home">${foundHtml()}</div></div>`,

  statistik() {
    if (!lib.profile) return loaded || !api.loggedIn() ? html`<div class="blank"><h1>Statistik</h1><p class="muted">Hier siehst du, wie deine Songs in Discover ankommen. Dafür brauchst du ein Profil.</p><p style="margin-top:14px"><a class="btn btn-main" href="#/profil">Profil erstellen</a></p></div>` : html`<p class="muted">Wird geladen</p>`;
    if (!stats || stats.error) return html`<p class="muted">${stats?.error ?? "Wird geladen"}</p>`;
    const top = lib.songs.map((s) => ({ s, n: sum("play", 0, span, s.id) })).filter((x) => x.n).sort((a, b) => b.n - a.n), say = insights(top);
    return html`<div class="page"><div class="head"><div><h1>Statistik</h1><p class="sub">Deine Songs in Discover</p></div><div class="span" role="group" aria-label="Zeitraum">${[7, 30, 90].map((n) => html`<button data-act="span" data-n="${n}" aria-pressed="${n === span}">${n} Tage</button>`)}</div></div>
      <dl class="nums six">${[["play", "Wiedergaben"], ["like", "Gefällt mir"], ["follow", "Neue Follower"], ["visit", "Profilbesuche"], ["save", "Gespeichert"], ["talk", "Kommentare"]].map(([k, t]) => html`<div><dt>${t}</dt><dd class="num">${sum(k, 0, span)}</dd><dd class="sub num">davor ${sum(k, span, span * 2)}</dd></div>`)}</dl>
      <section class="sec">${chart()}</section>
      ${say.length ? html`<section class="sec"><h2>Das fällt auf</h2><ul class="news">${say.map((t) => html`<li>${t}</li>`)}</ul></section>` : ""}
      ${top.length ? html`<section class="sec"><h2>Songs</h2><ul class="rows">${top.map(({ s, n }) => html`<li class="row" data-song="${s.id}"><a class="open" href="#/song/${s.id}">${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="bar-n" style="--n:${(n / top[0].n) * 100}%"></span></span><span class="end num">${times(n)}</span></a></li>`)}</ul></section>`
        : html`<p class="muted" style="margin-top:28px">In diesem Zeitraum hat noch niemand zugehört. Teile dein Profil, damit andere es finden.</p>`}
      <p class="small muted" style="margin-top:26px">Dein eigenes Anhören zählt nicht mit. Wer zugehört hat, steht unter <a href="#/zuhoerer">Zuhörer</a>.</p></div>`;
  },

  profil(slug) {
    const own = !slug || slug === lib.profile?.slug, got = person?.slug === (own ? lib.profile?.slug : slug) ? person : null, p = own && lib.profile ? { ...lib.profile, songs: got?.songs, followers: got?.followers } : got, follows = lib.follows?.includes(p?.slug);
    if (own && !p) return api.loggedIn() && !loaded ? html`<p class="muted">Wird geladen</p>` : html`<div class="blank"><h1>Dein Profil</h1><p class="muted">Zeig anderen deine Musik. Zu hören sind dort nur Songs, die du selbst veröffentlichst. Alle anderen bleiben privat.</p><p style="margin-top:14px"><button class="btn btn-main" data-act="profile-edit">Profil erstellen</button></p></div>`;
    if (!p) return html`<p class="muted">Wird geladen</p>`;
    if (p.error) return html`<h1>Nicht gefunden</h1><p class="muted" style="margin-top:8px">${p.error}</p>`;
    const l = p.songs;
    return html`<div class="page"><div class="me">${face(p)}<div style="min-width:0"><h1>${p.name}</h1><p class="sub num">${l ? [count(l.length), heardTimes(l.reduce((a, s) => a + s.plays, 0)), p.followers ? p.followers + " Follower" : ""].filter(Boolean).join(" · ") : ""}</p></div></div>
      ${p.blocked ? html`<p class="notes">Dein Profil ist nach einer Meldung gesperrt und für andere nicht sichtbar. Ist das ein Irrtum, schreib uns. Die Adresse steht im <a href="impressum.html">Impressum</a>.</p>` : ""}${p.bio ? html`<p class="notes">${p.bio}</p>` : ""}
      <div class="row-btns" style="margin:18px 0 30px">${own ? html`<button class="btn btn-main" data-act="profile-add">Song veröffentlichen</button><a class="btn btn-ghost" href="#/statistik">Statistik</a><button class="btn btn-ghost" data-act="profile-edit">Bearbeiten</button>` : ""}${own ? "" : html`<button class="btn ${follows ? "btn-ghost" : "btn-main"}" data-act="follow" data-slug="${p.slug}" data-name="${p.name}" aria-pressed="${!!follows}">${follows ? "Folgst du" : "Folgen"}</button>`}<button class="btn btn-ghost" data-act="profile-send" data-slug="${p.slug}" data-name="${p.name}">Profil teilen</button>${own ? "" : html`<button class="btn btn-ghost" data-act="profile-report" data-slug="${p.slug}" data-name="${p.name}">Melden</button>`}</div>
      ${!l ? "" : l.length ? html`<div class="sec-head"><h2>Songs</h2><div>${shuffleBtn("person")}${playBtn(l[0].id, "person")}</div></div><ul class="rows">${l.map((s) => pubRow(s, "person"))}</ul>` : html`<p class="muted">Noch keine veröffentlichten Songs.</p>`}</div>`;
  },

  likes() {
    const own = lib.songs.filter((s) => s.fav), l = lib.liked ?? [], first = own[0]?.id ?? l[0]?.id;
    return html`<div class="page"><div class="head"><div><h1>Lieblingssongs</h1><p class="sub">${count(own.length + l.length)}</p></div><div>${first ? html`${shuffleBtn("liked")}${playBtn(first, "liked")}` : ""}</div></div>
      ${first ? html`<ul class="rows">${own.map((s) => row(s, "liked"))}${l.map((s) => pubRow(s, "liked"))}</ul>` : html`<p class="muted">Tippe bei deinen Songs auf das Herz oder bei Songs aus Discover auf „Gefällt mir“. Dann findest du sie hier.</p>`}
      ${own.length && api.loggedIn() ? html`<p class="small muted" style="margin-top:14px">Deine eigenen Lieblingssongs speichert die App auch offline.</p>` : ""}</div>`;
  },

  aufgaben(arg) {
    const is = { erledigt: (c) => c.done, lob: (c) => !c.done && isPraise(c) }[arg] ?? isTask, num = (f) => lib.songs.reduce((a, s) => a + s.comments.filter(f).length, 0);
    const open = num(isTask), good = num((c) => !c.done && isPraise(c)), groups = lib.songs.map((s) => ({ s, l: s.comments.filter(is) })).filter((g) => g.l.length);
    return html`<div class="page tasks">${feedTabs("aufgaben")}
      <div class="chips" role="group" aria-label="Anzeigen">${[["", open ? `Offen ${open}` : "Offen"], ["erledigt", "Erledigt"], ["lob", good ? `Lob ${good}` : "Lob"]].map(([k, t]) => html`<button data-act="go" data-h="#/aufgaben${k ? "/" + k : ""}" aria-pressed="${(arg ?? "") === k}">${t}</button>`)}</div>
      ${groups.length ? groups.map(({ s, l }) => html`<h3><a href="#/song/${s.id}">${s.title}</a></h3><ul class="comments">${l.map((c) => { const v = s.versions.find((x) => x.id === c.version); return comment(c, { mine: true, del: false, jump: html`data-act="mark" data-song="${s.id}" data-v="${c.version}"`, extra: s.versions.length > 1 && v ? html`<span class="pill">${v.label}</span>` : "" }); })}</ul>`)
        : html`<p class="muted">${arg === "erledigt" ? "Noch nichts erledigt." : arg === "lob" ? "Noch kein Lob. Kommentare wie „Hook ist super“ landen hier statt bei den Aufgaben." : "Keine offenen Aufgaben. Kommentare zu deinen Songs stehen hier, bis du sie abhakst."}</p>`}</div>`;
  },

  papierkorb() {
    const l = lib.trash ?? [];
    return html`<div class="page"><div class="head"><div><h1>Papierkorb</h1><p class="sub">Gelöschte Songs bleiben hier 30 Tage.</p></div>${l.length ? html`<button class="btn btn-ghost" data-act="trash-empty">Leeren</button>` : ""}</div>
      ${l.length ? html`<ul class="rows">${l.map((t) => html`<li class="who"><span style="min-width:0"><b class="cut">${t.title}</b><span class="sub">${daysLeft(t.deleted)}</span></span><span class="row-btns"><button class="btn btn-ghost" data-act="trash-back" data-id="${t.id}">Wiederherstellen</button><button class="icon" data-act="trash-del" data-id="${t.id}" data-t="${t.title}" aria-label="${t.title} endgültig löschen">${icon("x")}</button></span></li>`)}</ul>`
        : html`<p class="muted">Der Papierkorb ist leer.</p>`}</div>`;
  },

  verlauf() {
    const l = store.get("recent", []);
    lists.recent = l.map((x) => lookup(x.id)?.id).filter(Boolean);
    return html`<div class="page"><div class="head"><div><h1>Zuletzt gehört</h1><p class="sub">Nur auf diesem Gerät</p></div></div>${l.length ? html`<ul class="rows">${l.map((x) => { const s = lookup(x.id); return s ? row(s, "recent")
      : x.token ? html`<li class="row"><a class="open" href="#s=${x.token}">${cover(x)}<span style="min-width:0"><b class="cut">${x.title}</b><span class="sub cut">${x.artist}</span></span><span class="end">${ago(x.at / 1000)}</span></a></li>` : ""; })}</ul>`
      : html`<p class="muted">Hier stehen die Songs, die du zuletzt gehört hast.</p>`}</div>`;
  },

  funktionen: () => html`<div class="page slim"><div class="head"><div><h1>Alle Funktionen</h1><p class="sub">Was iTape kann und wo du es findest</p></div></div>
    <div class="features">${FEATURES.map(([g, l], i) => html`<details data-g="${i}" ${openFeat.has(i) ? "open" : ""}><summary>${g}</summary><dl>${l.map(([n, t]) => html`<dt>${n}</dt><dd>${t}</dd>`)}</dl></details>`)}</div></div>`,

  hoerkurven() {
    if (!api.loggedIn()) return html`<div class="blank"><h1>Hörkurven</h1><p class="muted">Dafür brauchst du ein Konto: Dann siehst du, an welcher Stelle deine Hörer abspringen.</p><p style="margin-top:14px"><a class="btn btn-main" href="#/anmelden/neu">Konto erstellen</a></p></div>`;
    const l = curveAll().filter((x) => song(x.song)).sort((a, b) => b.n - a.n), ok = l.filter((x) => x.n >= MIN), few = l.filter((x) => x.n < MIN);
    return html`<div class="page">${feedTabs("hoerkurven")}<p class="muted" style="margin-bottom:14px">Wo Hörer dranbleiben, zurückspulen und abspringen</p>
      ${curveList === false ? html`<p class="muted">Wird geladen …</p>` : ok.length ? html`<ul class="rows curves">${ok.map((x) => { const s = song(x.song); return html`<li class="row"><a class="open" href="#/song/${s.id}" data-curve="${s.id}">${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut">${curveLine(x)} · ${x.n} Durchgänge</span></span>${curveSvg(x, curveStats(x), true)}</a></li>`; })}</ul>`
        : html`<p class="muted">${NO_CURVE}</p>`}
      ${few.length ? html`<section class="sec"><h2>Noch zu wenig Hörer</h2><ul class="rows">${few.map((x) => { const s = song(x.song); return html`<li class="row"><a class="open" href="#/song/${s.id}">${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="sub">${x.n === 1 ? "1 Durchgang" : x.n + " Durchgänge"}, ab ${MIN} gibt es die Kurve</span></span></a></li>`; })}</ul></section>` : ""}
      <p class="small muted" style="margin-top:22px">Gezählt wird, wer über deinen Link, in Discover oder in einer gemeinsamen Playlist hört. Du selbst zählst nicht. Die Kurve gilt für die aktuelle Version, eine neue Version beginnt bei null.</p></div>`;
  },

  zuhoerer() {
    const all = heard(), sum = (l) => l.reduce((a, p) => a + p.n, 0), who = new Map(), top = lib.songs.map((s) => ({ s, n: plays(s.id) })).filter((x) => x.n).sort((a, b) => b.n - a.n);
    for (const p of all) { const k = p.name.toLowerCase(), o = who.get(k) ?? { name: p.name, n: 0, songs: 0, last: 0 }; o.n += p.n; o.songs++; o.last = Math.max(o.last, p.last); who.set(k, o); }
    const named = [...who.values()].filter((o) => o.name).length;
    return html`<div class="page">${feedTabs("zuhoerer")}
      ${all.length ? html`<dl class="nums"><div><dt>Wiedergaben</dt><dd class="num">${sum(all)}</dd></div><div><dt>Leute</dt><dd class="num">${named}</dd></div><div><dt>Gehörte Songs</dt><dd class="num">${top.length}</dd></div></dl>
        <section class="sec"><h2>Songs</h2><ul class="rows">${top.map(({ s, n }) => html`<li class="row" data-song="${s.id}"><a class="open" href="#/song/${s.id}">${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="bar-n" style="--n:${(n / top[0].n) * 100}%"></span></span><span class="end num">${times(n)}</span></a></li>`)}</ul></section>
        <section class="sec"><h2>Leute</h2><ul class="rows">${[...who.values()].sort((a, b) => b.n - a.n).map((o) => html`<li class="who"><span style="min-width:0"><b class="cut">${o.name || "Ohne Namen"}</b><span class="sub">${count(o.songs)}, zuletzt ${ago(o.last)}</span></span><span class="num">${times(o.n)}</span></li>`)}</ul></section>
        <section class="sec"><h2>Zuletzt</h2>${people(all.slice(0, 30))}</section>` : html`<p class="muted">Noch hat niemand über einen Link zugehört. Sende einen Song, dann siehst du hier, wer ihn gehört hat und wie oft.</p>`}
      ${bell()}<p class="small muted" style="margin-top:22px">Gezählt wird nach ein paar Sekunden Wiedergabe über einen Teilen-Link. Namen geben die Zuhörer selbst an.</p></div>`;
  },

  songs() {
    const sorts = [["datum-", "Zuletzt geändert"], ["datum", "Älteste zuerst"], ["titel", "Titel"], ["kuenstler", "Künstler"], ["stand", "Stand"], ["tonart", "Tonart"], ["tempo", "Tempo"], ["dauer", "Dauer"]], now = sorts.some(([k]) => k === filter.sort) ? filter.sort : filter.sort.slice(0, -1);
    return html`<div class="page songs"><div class="head"><h1>Alle Songs</h1>${lib.songs.length ? html`<div>${shuffleBtn("lib")}${playBtn("", "lib")}</div>` : ""}</div>
      <div class="list-tools"><div class="filter"><input id="q" type="search" placeholder="Suchen" aria-label="In der Liste suchen" value="${filter.q}"><select id="sort" aria-label="Sortieren">${sorts.map(([k, n]) => html`<option value="${k}" ${k === now ? "selected" : ""}>${n}</option>`)}</select></div><div id="chips">${chipsHtml()}</div></div>
      ${lib.songs.length && !lib.songs.some(stageOf) ? html`<p class="sub hint">Neu: Leg für jeden Song fest, wie weit er ist, von „Idee“ bis „Fertig“. <span class="wide-only">Klicke dafür in die Spalte „Stand“.</span><span class="slim-only">Tippe dafür auf die drei Punkte.</span></p>` : ""}${mergeHint()}<div id="list">${listHtml()}</div></div>`;
  },

  playlist(id) {
    const p = lib.playlists.find((x) => x.id === id);
    if (!p) return missing();
    const list = p.songs.map(lookup).filter(Boolean);
    return split(mosaic(p), p.title, [KIND[p.kind], p.release && relText(p.release), list.every((s) => s.artist === list[0].artist) && list[0]?.artist, count(list.length), length(list.reduce((a, s) => a + currentOf(s).duration, 0)), offList(p.id) && "Offline"].filter(Boolean).join(" · "),
      list.length ? html`${shuffleBtn(id)}${playBtn(list[0].id, id)}` : "",
      html`${p.members?.length || p.mine === false ? html`<p class="sub" style="margin-top:6px">Gemeinsam: ${[p.mine === false ? p.by : "Du", ...p.members.map((m) => m.name)].join(", ")}</p>` : ""}<button class="wide" data-act="pl-add" data-id="${id}">${icon("plus")}Songs hinzufügen</button>
        <ul class="rows">${list.map((s, i) => row(s, id, html`data-pl="${id}"`, i + 1))}</ul>`);
  },

  song(id) {
    const s = song(id);
    if (!s) return missing();
    const now = P.now(), v = (now?.song.id === id && now.version) || currentOf(s);
    return split(cover(s, true), s.title, [s.artist, s.clip ? "Ausschnitt" : "", s.versions.length > 1 || v.label !== "Version 1" ? v.label : "", guest ? "" : day(s.created), sound(v)].filter(Boolean).join(" · "),
      html`${guest && s.slug && !mine(s.link.token) ? html`<button class="icon ${isLiked(id) ? "on" : ""}" data-act="like" data-id="${id}" aria-pressed="${isLiked(id)}" aria-label="Gefällt mir" title="Gefällt mir">${icon("heart")}</button>` : ""}${guest ? guest.data.download && v.url && !s.token ? html`<a class="icon" aria-label="Herunterladen" title="Herunterladen" href="${api.full(v.url)}&download=${encodeURIComponent(s.title + "." + v.ext)}">${icon("down")}</a>` : ""
        : html`<button class="icon ${s.fav ? "on" : ""}" data-act="fav" data-id="${id}" aria-pressed="${s.fav}" aria-label="Favorit, offline speichern">${icon("heart")}</button>`}${playBtn(id, "one")}`,
      html`${guest?.data.by ? html`<p class="sub" style="margin-top:10px">Von <a href="#/profil/${guest.data.by.slug}">${guest.data.by.name}</a></p>` : ""}${guest ? "" : html`<p class="stage-line"><span class="sub">Stand</span>${stageSelect(s)}</p>`}${s.clip || s.team || (guest && mine()) ? "" : html`<button class="wide" data-act="to-list" data-id="${id}">${icon("tolist")}Zu Playlist hinzufügen</button>`}<div style="margin-top:22px">${wave(s, v)}<div class="times num"><span>${time(v.duration)}</span></div>${sections(s, v)}</div>
      ${s.notes ? html`<section class="sec"><h2>Notizen</h2><p class="notes">${s.notes}</p></section>` : ""}${songTabs(s, v)}`);
  },

  hochladen: () => html`<div class="page slim">${up.view(usage())}</div>`,
  anmelden: () => "",

  einstellungen() {
    const GB = 1073741824, ios = /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone, p = lib.plan ?? {}, on = api.loggedIn();
    const n = lib.songs.length, legal = LEGAL.map(([f, t]) => html`<a href="${f}.html">${t}</a>`);
    return html`<div class="page slim"><div class="head"><h1>Einstellungen</h1></div>
      ${on ? group("Konto", [setRow("E-Mail", html`<span class="cut">${api.email()}</span>`), setLink("Name in Partys", html`data-act="party-name"`, party.name()), setLink("Abmelden", html`data-act="logout"`), !p.boss && setLink("Konto löschen", html`data-act="account-del"`, "", "bad")])
        : group("Konto", [setLink("Konto erstellen", html`href="#/anmelden/neu"`), setLink("Anmelden", html`href="#/anmelden"`)], "Ohne Konto liegen deine Songs nur auf diesem Gerät. Mit Konto hast du sie überall und kannst sie teilen.")}
      ${group("Songs und Abo", [html`<div class="set tall"><span>${p.boss ? `${mb(lib.used)} von ${p.sale ? "100 GB" : "1024 MB"} belegt, ${count(n)}.` : `${n} von ${p.limit ?? 20} Songs.`}</span><div class="prog" style="--p:${Math.min(100, p.boss ? (lib.used / GB) * (p.sale ? 1 : 100) : (n / (p.limit ?? 20)) * 100)}%"><i></i></div></div>`, html`<div class="set tall">${p.boss ? "" : plans(p)}${aboHtml(p, on)}</div>`])}
      ${lib.reports?.length ? group("Meldungen", lib.reports.map((r) => html`<div class="set"><span style="min-width:0"><b class="cut">${r.title ? `„${r.title}“ von ${r.name}` : "Profil " + r.name}${r.blocked ? ", gesperrt" : ""}</b><span class="sub">${r.body}${r.mail ? ` (${r.mail})` : ""}</span></span><button class="icon" data-act="report-menu" data-id="${r.id}" aria-label="Meldung bearbeiten">${icon("more")}</button></div>`)) : ""}
      ${playHtml()}
      ${group("Hochladen", [setPick("Qualität", "quality", up.QUALITY.map(([k, t]) => [k, t, k === up.quality()]))], "Ohne Verlust klingt der Song genau wie deine Datei, braucht aber 3- bis 5-mal so viel Platz und mobile Daten.")}
      ${on && bounce.available ? bounceHtml() : ""}
      ${on ? pushHtml() : ""}
      ${ios ? group("Als App installieren", [html`<div class="set tall"><span>In Safari unten auf Teilen tippen, dann auf „Zum Home-Bildschirm“.</span></div>`], on ? "" : "Das schützt auch deine Songs: Safari löscht sie sonst, wenn du die Seite länger nicht öffnest.") : ""}
      ${on || n ? group("Speicher und Sicherung", [on && setRow("Offline gespeichert", offline.saved.size ? count(offline.saved.size) : "Noch nichts"), n && setSwitch("Alle Versionen sichern", html`id="zipall"`), n && setLink("Sicherung herunterladen", html`data-act="backup"`), on && setLink("Papierkorb", html`href="#/papierkorb"`, lib.trash?.length ? count(lib.trash.length) : "Leer")],
        [on && "Lieblingssongs lädt die App von selbst herunter, ganze Playlists über das Menü der Playlist.", n && "Die Sicherung ist eine ZIP-Datei mit Songs, Bildern, Songtexten, Notizen und Kommentaren."].filter(Boolean).join(" ")) : ""}
      ${group("Aussehen", [setRow("Design", html`<span class="duo" role="group" aria-label="Design">${[["dark", "Dunkel"], ["light", "Hell"]].map(([k, t]) => html`<button data-act="theme" data-t="${k}" aria-pressed="${NCTheme.get() === k}">${t}</button>`)}</span>`)])}
      ${group("Über iTape", [update.state.now && html`<div class="set"><span>iTape ${update.state.now}${update.outdated() ? ` ist veraltet, ${update.outdated()} ist verfügbar.` : " ist aktuell."}</span>${update.outdated() ? html`<button class="btn btn-main" data-act="${update.ready() ? "update" : "update-now"}">Updaten</button>` : ""}</div>`, news.length && setLink("Neuigkeiten", html`data-act="news"`), setLink("Alle Funktionen", html`href="#/funktionen"`)])}
      <nav class="legal-links" aria-label="Rechtliches">${legal}</nav></div>`;
  },
};
// ---------- 2.2: Projekte, Versionen, Abschnitte, Abstimmung, Sicherung ----------
const KIND = { album: "Album", ep: "EP", projekt: "Projekt" };
const openFeat = new Set([0]); // aufgeklappte Bereiche in „Alle Funktionen“
const projects = () => lib.playlists.filter((p) => KIND[p.kind]).sort((a, b) => (a.release ?? Infinity) - (b.release ?? Infinity));
// Kachel „Lieblingssongs“: die Cover der ersten Lieblingssongs, ein kleines Herz darauf. Leer: pinke Fläche mit Herz.
function likesTile() {
  const l = [...lib.songs.filter((s) => s.fav), ...(lib.liked ?? [])], pics = l.slice(0, 4).map(picture), n = l.length;
  const art = !n ? html`<span class="cover likes empty">${icon("heart")}</span>`
    : html`<span class="cover likes ${pics.length >= 4 ? "four" : ""}">${(pics.length >= 4 ? pics : pics.slice(0, 1)).map((p) => html`<img src="${p}" alt="" loading="lazy">`)}<i class="badge">${icon("heart")}</i></span>`;
  return html`<li><a href="#/likes">${art}<b class="cut">Lieblingssongs</b><span class="sub cut">${n ? count(n) : "Noch leer"}</span></a></li>`;
}
const favCount = () => lib.songs.filter((s) => s.fav).length + (lib.liked?.length ?? 0);
const offList = (id) => api.loggedIn() && store.get("offlists", []).includes(id);
function relText(ms) {
  const d = Math.ceil((ms - Date.now()) / 86400000), date = new Date(ms).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric" });
  return d > 1 ? `Release in ${d} Tagen` : d === 1 ? "Release morgen" : ms > Date.now() - 86400000 ? "Release heute" : "Erschienen am " + date;
}
const daysLeft = (ms) => { const d = Math.max(0, 30 - Math.floor((Date.now() - ms) / 86400000)); return d <= 1 ? "Wird bald endgültig gelöscht" : `Noch ${d} Tage`; };
const projFields = (p = {}) => html`<label class="field"><span>Art</span><select name="kind">${[["", "Playlist"], ["album", "Album"], ["ep", "EP"], ["projekt", "Projekt"]].map(([k, t]) => html`<option value="${k}" ${k === (p.kind ?? "") ? "selected" : ""}>${t}</option>`)}</select></label>
  <label class="field"><span>Release-Datum (freiwillig)</span><input type="date" name="rel" value="${p.release ? inputTime(p.release).slice(0, 10) : ""}"></label>`;
const relOf = (f) => f.get("rel") ? new Date(f.get("rel") + "T00:00").getTime() : null;
// Versionen: die aktuelle oben, alle anderen zum Aufklappen
const openVers = new Set();
const vrow = (s, x) => html`<li class="row"><button class="open nr" data-act="play-v" data-id="${s.id}" data-v="${x.id}"><span class="no num">${s.versions.length - s.versions.indexOf(x)}</span><span style="min-width:0"><b class="cut">${x.label}</b><span class="sub num">${[day(x.created), time(x.duration), kind(x), mb(x.size), sound(x)].filter(Boolean).join(" · ")}</span></span>
  <span class="end">${x.id === s.current ? "Aktuell" : ""}</span></button><button class="icon" data-act="v-menu" data-id="${s.id}" data-v="${x.id}" aria-label="Mehr zu ${x.label}">${icon("more")}</button></li>`;
function versionsHtml(s) {
  const cur = currentOf(s), rest = s.versions.filter((x) => x !== cur), newer = rest.some((x) => x.created > cur.created), auto = s.auto !== false;
  return html`<section class="versions"><label class="wide"><input class="sr" type="file" id="newver" data-id="${s.id}" accept="${up.ACCEPT}">${icon("plus")}Neue Version</label>
    ${rest.length ? html`<button class="wide" data-act="compare" data-id="${s.id}">${icon("play")}Versionen vergleichen</button>
      <label class="check" style="margin:14px 0 4px"><input type="checkbox" id="auto" data-id="${s.id}" ${auto ? "checked" : ""}>Immer die neueste Version</label>` : ""}
    <ul class="rows">${vrow(s, cur)}</ul>
    ${rest.length ? html`<details data-id="${s.id}" ${openVers.has(s.id) ? "open" : ""}><summary>${newer ? "Weitere Versionen" : "Ältere Versionen"} (${rest.length})</summary><ul class="rows">${rest.map((x) => vrow(s, x))}</ul></details>` : ""}
    <p class="small muted" style="margin-top:10px">${rest.length ? (auto ? "Jede neue Version wird von selbst die aktuelle. " : "Die aktuelle Version bleibt, bis du eine andere wählst. ") : ""}Teilen-Links spielen immer die aktuelle Version.</p></section>`;
}
// Songs als Versionen zusammenfassen
const groupKey = (g) => g.songs.map((s) => s.id).sort().join(",");
const groups = () => api.loggedIn() ? versionGroups(lib.songs.filter((s) => !s.link && !s.team)) : [];
function mergeHint() {
  const no = store.get("mergeNo", []), g = groups().find((x) => !no.includes(groupKey(x)));
  if (!g) return "";
  const k = groupKey(g), n = g.songs.length;
  return html`<div class="merge-hint"><p><b>${n} Songs „${g.base}“</b><span class="sub">sehen aus wie Versionen eines Songs</span></p><div class="row-btns"><button class="btn btn-main" data-act="merge-hint" data-key="${k}">Als Versionen zusammenfassen</button><button class="btn btn-ghost" data-act="merge-no" data-key="${k}">Nein</button></div></div>`;
}
function mergeSheet(id, key) {
  const g = key ? groups().find((x) => groupKey(x) === key) : groups().find((x) => x.songs.some((s) => s.id === id));
  const pre = new Set(g ? g.songs.map((s) => s.id) : [id]), first = [...lib.songs].sort((a, b) => (pre.has(b.id) - pre.has(a.id)) || b.created - a.created);
  const base = g?.base ?? song(id).title;
  form("Als Versionen zusammenfassen", html`${field("Name des Songs", "t", base)}
    <p class="small muted">Der neueste Song wird der eine Song, die anderen werden seine Versionen. Kommentare, Zuhörer, Links und Playlists ziehen mit.</p>
    <div class="merge-list">${first.map((s) => html`<label class="check"><input type="checkbox" name="s" value="${s.id}" ${pre.has(s.id) ? "checked" : ""}><span class="cut">${s.title}</span><span class="sub num">${s.versions.length > 1 ? s.versions.length + " Versionen · " : ""}${day(s.created)}</span></label>`)}</div>`, "Zusammenfassen", async (f) => {
    const pick = lib.songs.filter((s) => f.getAll("s").includes(s.id)).sort((a, b) => b.created - a.created);
    if (pick.length < 2) throw new Error("Wähle mindestens zwei Songs.");
    const title = f.get("t").trim() || base, labels = {};
    for (const s of pick) {
      const end = suffixOf(s.title, title) || (s.title === title ? "" : s.title);
      for (const v of s.versions) labels[v.id] = (end ? (s.versions.length > 1 || !/^Version \d+$/.test(v.label) ? end + " " + v.label : end) : v.label).slice(0, 60);
    }
    const r = await act("song_merge", { into: pick[0].id, from: pick.slice(1).map((s) => s.id), title, labels });
    toast(`${pick.length} Songs sind jetzt ein Song mit Versionen.`);
    location.hash = "#/song/" + r.id;
  });
}
function splitSheet(s, v) {
  form("Als eigenen Song abtrennen", html`${field("Name des neuen Songs", "t", /^Version \d+$/.test(v.label) ? `${s.title} (${v.label})` : v.label)}<p class="small muted">„${v.label}“ wird ein eigener Song, mit ihren Kommentaren. Bei „${s.title}“ bleiben die anderen Versionen.</p>`, "Abtrennen", async (f) => {
    const r = await act("version_split", { id: v.id, title: f.get("t") });
    toast("Ist jetzt ein eigener Song."); location.hash = "#/song/" + r.id;
  });
}
// Abschnitte setzen: Zeit und Name
function marksSheet(id, vid) {
  const s = song(id), v = s?.versions.find((x) => x.id === vid);
  if (!v) return;
  const l = [...(v.marks ?? [])], here = P.now()?.version.id === vid ? P.position() : 0, save = async (list) => { await act("marks_save", { version: vid, marks: list }); marksSheet(id, vid); };
  const el = openSheet(html`<div class="stack"><h2>Abschnitte</h2><p class="muted">${s.title}, ${v.label}. Alle, die den Song hören, sehen die Abschnitte und können hinspringen.</p>
    ${l.length ? html`<ul class="marklist" style="list-style:none;padding:0;margin:0">${l.map((m, i) => html`<li><span class="num">${time(m.at)}</span><b>${m.label}</b><button class="icon" data-mi="${i}" aria-label="${m.label} entfernen">${icon("x")}</button></li>`)}</ul>` : ""}
    <form class="stack"><div class="clipbar">${field("Zeit (Minute:Sekunde)", "a", time(here), html`inputmode="numeric" pattern="[0-9]{1,3}:[0-5][0-9]" required`)}<label class="field"><span>Name</span><input name="l" list="marknames" maxlength="30" required autocomplete="off" placeholder="Hook"></label></div>
      <datalist id="marknames">${["Intro", "Strophe", "Pre-Hook", "Hook", "Bridge", "Drop", "Outro"].map((n) => html`<option value="${n}"></option>`)}</datalist>
      <p class="err" role="alert"></p><div class="row-btns"><button class="btn btn-main">Hinzufügen</button><button type="button" class="btn btn-ghost" data-x>Fertig</button></div></form></div>`);
  const f = $("form", el);
  $("[data-x]", el).onclick = closeSheet;
  el.onclick = (e) => { const b = e.target.closest("[data-mi]"); if (b) save(l.filter((_, i) => i !== +b.dataset.mi)).catch((x) => toast(x.message)); };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const [m, sec] = f.a.value.split(":").map(Number), at = m * 60 + sec;
    if (at >= v.duration) { $(".err", f).textContent = `Der Song ist nur ${time(v.duration)} lang.`; return; }
    try { await save([...l, { at, label: f.l.value }]); } catch (x) { $(".err", f).textContent = x.message; }
  };
}
// Songtext synchronisieren: Song läuft von vorn, bei jeder neuen Zeile tippen
function syncLyrics(id, from = 0) {
  const s = song(id), all = parseLyrics(s?.lyrics ?? "").lines.filter((l) => l.text.trim()), lines = all.map((l) => l.text);
  if (!lines.length) return;
  // Zeilen vor „from“ behalten ihre Zeit; fehlt dort eine, geht es ab der ersten Lücke los
  const keep = all.slice(0, from).findIndex((l) => l.at === null); if (keep >= 0) from = keep;
  const times = all.slice(0, from).map((l) => l.at), start = from ? Math.max(0, (all[from]?.at ?? times.at(-1)) - 3) : 0, base = from;
  const v = currentOf(s);
  P.play([{ song: id, version: v.id }], 0, start);
  const el = openSheet(html`<div class="stack sync"><h2>Songtext synchronisieren</h2><p class="muted">${from ? `Der Song läuft ab ${time(start)}. Die Zeilen davor behalten ihre Zeit.` : "Der Song läuft von vorn."} Tippe auf den großen Knopf, sobald die angezeigte Zeile beginnt.</p>
    <p class="small muted num" data-k></p><p class="next-line" data-n></p><p class="small muted" data-after></p>
    <button class="btn btn-main big-tap" data-do="tap">Zeile beginnt jetzt</button>
    <div class="row-btns"><button class="btn btn-ghost" data-do="undo">Eine Zeile zurück</button><button class="btn btn-ghost" data-do="restart">${from ? "Ab hier neu" : "Von vorn"}</button><button class="btn btn-ghost" data-do="save">Speichern</button><button class="btn btn-ghost" data-do="stop">Abbrechen</button></div></div>`);
  const draw = () => {
    const i = times.length;
    $("[data-k]", el).textContent = `Zeile ${Math.min(i + 1, lines.length)} von ${lines.length}`;
    $("[data-n]", el).textContent = i < lines.length ? lines[i] : "Fertig! Tippe auf Speichern.";
    $("[data-after]", el).textContent = lines[i + 1] ? "Danach: " + lines[i + 1] : "";
    $("[data-do=tap]", el).disabled = i >= lines.length;
  };
  draw();
  el.onchange = null;
  el.onclick = async (e) => {
    const d = e.target.closest("[data-do]")?.dataset.do;
    if (!d) return;
    if (d === "tap" && times.length < lines.length) times.push(Math.max(0, P.position() - 0.2)); // Reaktionszeit
    if (d === "undo" && times.length) { times.pop(); P.seek(Math.max(0, (times.at(-1) ?? 0) - 1)); }
    if (d === "restart") { times.length = base; P.seek(start); }
    if (d === "stop") return closeSheet();
    if (d === "save") {
      if (times.length <= base) return toast("Tippe zuerst bei den Zeilen auf den Knopf.");
      el.onclick = null;
      // Zeilen nach der neu getippten Stelle behalten ihre alte Zeit, wenn sie danach liegt
      const out = lines.map((_, i) => i < times.length ? times[i] : all[i].at !== null && all[i].at > times.at(-1) ? all[i].at : null);
      try { await act("song_update", { id, lyrics: toLrc(lines, out) }); closeSheet(); toast(out.every((t) => t !== null) ? "Der Songtext läuft jetzt mit dem Song mit." : "Gespeichert. Einige Zeilen haben noch keine Zeit."); } catch (x) { toast(x.message); }
      return;
    }
    draw();
  };
}
// Songtext bearbeiten: jede Zeile mit ihrer Zeit, anhören, verschieben, ab einer Zeile neu tippen, Text ändern
function lyricsEditor(id) {
  const s = song(id);
  if (!s?.lyrics) return;
  const all = parseLyrics(s.lyrics).lines.filter((l) => l.text.trim()), lines = all.map((l) => l.text), times = all.map((l) => l.at);
  let dirty = false;
  const row = (i) => html`<li data-li="${i}"><button class="num" data-play="${i}" ${times[i] === null ? "disabled" : ""} aria-label="Ab hier anhören">${times[i] === null ? "–:––" : time(times[i]) + "." + Math.floor((times[i] % 1) * 10)}</button><span class="txt">${lines[i]}</span>
    <span class="nudge"><button class="icon" data-n="${i}" data-d="-0.25" ${times[i] === null ? "disabled" : ""} aria-label="Früher">−</button><button class="icon" data-n="${i}" data-d="0.25" ${times[i] === null ? "disabled" : ""} aria-label="Später">+</button></span><button class="btn btn-ghost small" data-from="${i}">Ab hier</button></li>`;
  const el = openSheet(html`<div class="stack lyr-edit"><h2>Songtext bearbeiten</h2><p class="muted">Tippe auf eine Zeit, um dort hinzuhören. Mit − und + kommt eine Zeile eine Viertelsekunde früher oder später. „Ab hier“ tippt die Zeilen ab dieser Stelle neu, alles davor bleibt.</p>
    <ul class="lyrlist">${lines.map((_, i) => row(i))}</ul>
    <div class="row-btns"><button class="btn btn-main" data-do="save">Fertig</button><button class="btn btn-ghost" data-do="text">Text ändern</button><button class="btn btn-ghost" data-do="all">Alles neu synchronisieren</button>${hasStamps(s.lyrics) ? html`<button class="btn btn-ghost" data-do="clear">Zeiten löschen</button>` : ""}</div></div>`);
  const v = currentOf(s), store = async () => { if (dirty) await act("song_update", { id, lyrics: toLrc(lines, times) }); dirty = false; };
  el.onchange = null;
  el.onclick = async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    try {
      if (t.dataset.play) { const at = times[+t.dataset.play]; P.now()?.song.id === id ? P.seek(at) : P.play([{ song: id, version: v.id }], 0, at); return; }
      if (t.dataset.n) {
        const i = +t.dataset.n; times[i] = Math.max(0, Math.round((times[i] + +t.dataset.d) * 100) / 100); dirty = true;
        $(`[data-li="${i}"]`, el).outerHTML = row(i);
        if (P.now()?.song.id === id) P.seek(Math.max(0, times[i] - 1)); else P.play([{ song: id, version: v.id }], 0, Math.max(0, times[i] - 1));
        return;
      }
      if (t.dataset.from) { await store(); return syncLyrics(id, +t.dataset.from); }
      const d = t.dataset.do;
      if (d === "save") { await store(); closeSheet(); toast("Gespeichert."); }
      if (d === "all") { await store(); syncLyrics(id); }
      if (d === "clear") form("Zeiten löschen?", html`<p class="muted">Der Text bleibt, er läuft dann nur nicht mehr mit dem Song mit.</p>`, "Zeiten löschen", () => act("song_update", { id, lyrics: lines.join("\n") }), true);
      if (d === "text") { await store(); form("Text ändern", html`<label class="field"><span>Songtext</span><textarea name="lyrics" rows="12" required>${lines.join("\n")}</textarea></label><p class="small muted">Gleiche Zeilen behalten ihre Zeit. Neue oder geänderte Zeilen kannst du danach mit „Ab hier“ synchronisieren.</p>`, "Speichern", async (f) => { await act("song_update", { id, lyrics: retime(toLrc(lines, times), f.get("lyrics")) }); setTimeout(() => lyricsEditor(id), 300); }); }
    } catch (x) { toast(x.message); }
  };
}
// Abstimmung: zwei Versionen, A und B
function voteForm(id) {
  const s = song(id), pick = (name, sel) => html`<select name="${name}">${s.versions.map((v, i) => html`<option value="${v.id}" ${i === sel ? "selected" : ""}>${v.label}</option>`)}</select>`;
  form("Welche Version ist besser?", html`<p class="muted">Wer den Link öffnet, hört zwei Versionen als A und B und stimmt ab. Welche welche ist, siehst nur du.</p>
    <div class="clipbar"><label class="field"><span>Erste Version</span>${pick("a", 1)}</label><label class="field"><span>Zweite Version</span>${pick("b", 0)}</label></div>`, "Link erstellen", async (f) => {
    if (f.get("a") === f.get("b")) throw new Error("Wähle zwei verschiedene Versionen.");
    await act("share_create", { kind: "song", target: id, vote: [f.get("a"), f.get("b")] });
    setTimeout(() => shareSheet("song", id));
  });
}
function voteResult(id, s) {
  const label = (v) => song(id)?.versions.find((x) => x.id === v)?.label ?? "gelöschte Version", n = (k) => s.votes?.[k] ?? 0, st = (k) => n(k) === 1 ? "1 Stimme" : n(k) + " Stimmen";
  return `A = ${label(s.vote.a)}: ${st("A")}, B = ${label(s.vote.b)}: ${st("B")}`;
}
function voteView() {
  const d = guest.data;
  return html`<div class="page"><h1>Welche Version ist besser?</h1><p class="sub">${[d.title, d.artist].filter(Boolean).join(" · ")}</p>
    <p class="muted" style="margin-top:10px">Hör dir beide an und stimm ab. Welche Version welche ist, siehst du nicht.</p>
    <div class="votes">${d.options.map((o) => html`<div><div class="song-info"><b class="key">${o.key}</b>${playBtn(o.song.id, "vote")}</div>${wave(o.song, o.song.versions[0], false)}<div class="times num"><span>${time(o.duration)}</span></div>
      <button class="btn ${d.picked === o.key ? "btn-main" : "btn-ghost"}" data-act="vote" data-k="${o.key}" aria-pressed="${d.picked === o.key}">${d.picked === o.key ? "Deine Stimme" : o.key + " ist besser"}</button></div>`)}</div>
    ${d.picked ? html`<p class="small muted" style="margin-top:14px">Du kannst deine Stimme jederzeit ändern.</p>` : ""}</div>`;
}
const blobOf = (u) => fetch(api.full(u)).then((r) => { if (!r.ok) throw new Error("Eine Datei ließ sich nicht laden. Bitte versuch es noch einmal."); return r.blob(); }, () => { throw new Error("Keine Verbindung zum Internet."); });
const infoText = (s) => [s.title, s.artist && "Künstler: " + s.artist, stageName(s) && "Stand: " + stageName(s), "Hochgeladen: " + day(s.created), "Versionen: " + s.versions.map((v) => v.label + (v.id === s.current ? " (aktuell)" : "")).join(", "),
  s.lyrics && "\nSongtext:\n" + plainLyrics(s.lyrics), s.notes && "\nNotizen:\n" + s.notes,
  s.comments.length && "\nKommentare:\n" + s.comments.map((c) => `${time(c.at)} ${c.name}: ${c.body}${c.done ? " (erledigt)" : ""}${s.versions.length > 1 ? " [" + (s.versions.find((v) => v.id === c.version)?.label ?? "") + "]" : ""}`).join("\n")].filter(Boolean).join("\n") + "\n";
const LEGAL = [["impressum", "Impressum"], ["datenschutz", "Datenschutz"], ["agb", "AGB"], ["widerruf", "Widerruf"], ["kuendigen", "Verträge hier kündigen"]];
const usage = () => lib.plan?.boss || !lib.plan ? "" : html`<p class="sub">${lib.songs.length} von ${lib.plan.limit} Songs${lib.plan.abo ? "" : html`, <a href="#/einstellungen">mehr Platz</a>`}</p>`;
const plans = (p) => html`<div class="plans">${[[!p.abo && !p.boss, "Gratis", "0 €", "20 Songs"], [!!p.abo, "Abo", "3,99 € im Monat", "100 Songs"]].map(([now, t, price, what]) => html`<div class="${now ? "now-plan" : ""}"><b>${t}</b><span>${what}</span><span class="sub">${price}</span><span class="state">${now ? "Aktiv" : "Nicht aktiv"}</span></div>`)}</div>`;
// Bausteine der Einstellungen: Karte mit Zeilen, rechts Wert, Schalter, Auswahl oder Pfeil
const group = (title, rows, foot = "") => html`<section class="group"><h2>${title}</h2><div class="card">${rows.filter(Boolean)}</div>${foot ? html`<p class="foot">${foot}</p>` : ""}</section>`;
const setRow = (label, value) => html`<div class="set"><span>${label}</span><span class="val">${value}</span></div>`;
const setLink = (label, to, value = "", cls = "") => { const body = html`<span>${label}</span>${value ? html`<span class="val cut">${value}</span>` : ""}`; return String(to).startsWith("href") ? html`<a class="set go" ${to}>${body}</a>` : html`<button class="set ${cls || "go"}" ${to}>${body}</button>`; };
const setSwitch = (label, attrs) => html`<label class="set"><span>${label}</span><input type="checkbox" class="switch" ${attrs}></label>`;
const setPick = (label, id, opts, dis = "") => html`<label class="set"><span>${label}</span><select id="${id}" ${dis}>${opts.map(([k, t, on]) => html`<option value="${k}" ${on ? "selected" : ""}>${t}</option>`)}</select></label>`;
function pushHtml() {
  const st = push.state(), ok = st === "an" || st === "aus", text = { an: "Du bekommst eine Mitteilung, wenn jemand deinen Song über einen Link hört.", aus: "Du kannst eine Mitteilung bekommen, wenn jemand deinen Song über einen Link hört.", gesperrt: "Mitteilungen sind für iTape gesperrt. Erlaube sie in den Einstellungen deines Geräts oder Browsers.",
    app: "Auf dem iPhone gehen Mitteilungen nur in der installierten App. In Safari auf Teilen tippen, dann auf „Zum Home-Bildschirm“.", nein: "Dieser Browser kann keine Mitteilungen empfangen." }[st];
  return group("Mitteilungen", [setSwitch("Wenn jemand zuhört", html`data-act="push" ${st === "an" ? "checked" : ""} ${ok ? "" : "disabled"}`), st === "an" && setSwitch("Wochenrückblick am Montag", html`id="weekly" ${lib.weekly !== false ? "checked" : ""}`)], text);
}
// Gleiche Lautstärke, Übergänge, alte Songs nachmessen
const unmeasured = () => { const skip = store.get("nomeasure", []); return lib.songs.flatMap((s) => s.versions.filter((v) => (v.loud === null || v.loud === undefined) && v.url && v.duration && !skip.includes(v.id))); };
function playHtml() {
  const n = unmeasured().length, dis = P.canMix ? "" : "disabled";
  return group("Wiedergabe", [setSwitch("Lautstärke angleichen", html`id="norm" ${P.settings.norm ? "checked" : ""} ${dis}`), setPick("Übergang zwischen Songs", "fade", [[0, "Aus"], [3, "3 Sekunden"], [6, "6 Sekunden"], [10, "10 Sekunden"]].map(([k, t]) => [k, t, k === P.settings.fade]), dis),
    n && setLink(n === 1 ? "1 älteren Song messen" : n + " ältere Songs messen", html`data-act="measure"`)],
    (P.canMix ? "Angleichen macht laute Songs leiser, damit alle ähnlich laut klingen. Beim Übergang blendet ein Song weich in den nächsten über." : "Auf iPhone und iPad erlaubt Apple Websites nicht, die Lautstärke zu ändern. Beides geht deshalb nur am PC, Mac und auf Android.") + (n ? " Messen lädt ältere Songs einmal herunter und bestimmt Lautstärke, Tonart und Tempo." : ""));
}
function aboHtml(p, on) {
  const p1 = (t) => html`<p class="muted small" style="margin:0 0 12px">${t}</p>`;
  if (p.boss) return html`${p1(`Du bist der Besitzer und brauchst kein Abo. Deine Songs haben keine Grenze. ${p.sale ? "Der Verkauf läuft, andere können das Abo kaufen." : "Der Verkauf ist aus, andere können das Abo noch nicht kaufen."}`)}
    <button class="btn ${p.sale ? "btn-ghost" : "btn-main"}" data-act="sale" data-on="${p.sale ? "" : 1}">${p.sale ? "Verkauf beenden" : "Verkauf starten"}</button>`;
  if (p.gift) return p1("Für dich ist das Abo kostenlos freigeschaltet.");
  if (p.abo) return html`${p1(`100 Songs sind freigeschaltet.${p.until ? (p.cancelled ? " Dein Abo endet am " : " Nächste Zahlung am ") + new Date(p.until * 1000).toLocaleDateString("de-DE") + "." : ""}`)}<button class="btn btn-ghost" data-act="abo-portal">Abo verwalten oder kündigen</button>`;
  const offer = p1("Das Abo ist nicht aktiv. Du kannst es jederzeit zum Ende des bezahlten Monats kündigen.");
  if (!on) return html`${offer}<p class="small muted">Dafür brauchst du ein Konto.</p>`;
  return html`${offer}${Date.now() - store.get("pay", 0) < 3600000 ? html`<p class="small" style="margin-bottom:12px">Schon bezahlt? Die Freischaltung dauert meist nur ein paar Sekunden.</p>` : ""}
    <div class="row-btns">${p.sale ? html`<button class="btn btn-main" data-act="abo-buy">Abo abschließen</button>` : html`<button class="btn btn-main" disabled>Bald verfügbar</button>`}<button class="btn btn-ghost" data-act="abo-key">Schlüssel einlösen</button></div>
    ${p.sale ? html`<p class="small muted" style="margin-top:10px">Es gelten die <a href="agb.html">AGB</a> und die <a href="widerruf.html">Widerrufsbelehrung</a>.</p>` : ""}`;
}
const count = (n) => n === 1 ? "1 Song" : n + " Songs";
// Bounce-Ordner im PC-Programm
function bounceHtml() {
  const b = bounce.state, when = (t) => new Date(t).toLocaleString("de-DE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return group("Bounce-Ordner", [b.dir && html`<div class="set bounce-dir"><span>Beobachtet</span><span class="val cut" title="${b.dir}">${b.dir}</span></div>`, setLink(b.dir ? "Anderen Ordner wählen" : "Ordner wählen", html`data-act="bounce-pick"`),
    setSwitch("Unbekannte Dateien als neuen Song anlegen", html`id="bouncenew" ${bounce.makeNew() ? "checked" : ""}`), b.dir && setLink("Ausschalten", html`data-act="bounce-off"`, "", "bad"), b.busy && setRow("Wird hochgeladen …", ""),
    b.log.length && html`<div class="set tall"><ul class="bounce-log">${b.log.map((l) => html`<li class="${l.ok ? "" : "bad"}"><span class="num">${when(l.at)}</span><span>${l.text || l.name + " (übersprungen)"}</span></li>`)}</ul></div>`],
    "Exportiere einen Song in diesen Ordner, zum Beispiel aus FL Studio, und er ist von selbst in iTape. Heißt die Datei wie einer deiner Songs („Regen v3.wav“), wird sie eine neue Version davon. Wer den Song in einer gemeinsamen Playlist hat oder seinen Link gespeichert hat, bekommt eine Mitteilung. Was du exportierst, während iTape zu ist, kommt beim nächsten Start dazu.");
}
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
  if (guest.data?.kind === "vote") return voteView();
  if (guest.data) return guest.data.songs.length === 1 ? pages.song(guest.data.songs[0].id) : sub ? pages.song(sub)
    : split(songs()[0], guest.data.title, [KIND[guest.data.project], guest.data.release && relText(guest.data.release), count(songs().length)].filter(Boolean).join(" · "), songs().length ? html`${shuffleBtn("all")}${playBtn(songs()[0].id, "all")}` : "", html`<ul class="rows" style="margin-top:14px">${songs().map((s, i) => row(s, "all", "", i + 1))}</ul>`);
  if (guest.starts) return html`<div class="login"><div><h1>${guest.soon || "Bald zu hören"}</h1><p class="muted" style="margin-top:8px">Hörbar ab ${when(guest.starts)}</p></div><p class="count num" id="count">${left(guest.starts)}</p></div>`;
  if (guest.need) return html`<div class="login"><h1>Passwort eingeben</h1><form id="unlock"><input name="pass" type="password" aria-label="Passwort" required autocomplete="off"><p class="err" role="alert">${guest.error}</p><button class="btn btn-main">Öffnen</button></form></div>`;
  return guest.error ? html`<div class="login"><h1>Das geht gerade nicht</h1><p class="muted">${guest.error}</p></div>` : html`<p class="muted">Wird geladen</p>`;
}
async function openGuest(password) {
  guest.password = password; guest.error = "";
  const g = guest;
  try { g.data = await openLink(g); if (g !== guest) return; guest.need = false; guest.starts = null; loadedAt = Date.now(); if (password) sessionStorage.setItem("tapes.pw." + guest.token, password); }
  catch (e) { if (g !== guest) return; guest.starts = e.starts ?? null; guest.soon = e.title; guest.need = !!e.needPassword; if (guest.need && e.status === 401) setPass(g.token); guest.error = guest.need && !password ? "" : e.message; }
  render();
  if (!guest?.data) return;
  if (guest.data.public || guest.data.kind === "vote") return; // aus Discover: gespeichert wird nur auf Wunsch
  if (inApp && !mine()) keep().catch(() => {});
  askName();
}
// Countdown bis zur Freigabe, danach öffnet sich der Link von selbst
const left = (ms) => { const s = Math.max(0, Math.floor((ms - Date.now()) / 1000)), d = Math.floor(s / 86400), two = (n) => String(n).padStart(2, "0"); return (d ? d + (d === 1 ? " Tag " : " Tage ") : "") + `${two(Math.floor(s / 3600) % 24)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`; };
setInterval(() => {
  const c = $("#count");
  if (!guest?.starts || !c) return;
  if (guest.starts <= Date.now()) { guest.starts = null; openGuest(guest.password); } else c.textContent = left(guest.starts);
}, 1000);
// Eigene Links zählen nicht mit
const mine = (token = guest.token) => lib.shares.some((s) => s.token === token);
function askName() {
  if (mine() || store.get("name") || sessionStorage.getItem("tapes.noname")) return;
  sessionStorage.setItem("tapes.noname", "1");
  form("Wer hört zu?", html`${field("Dein Name", "n", "", html`maxlength="40" required`)}<p class="small muted">${guest.data.songs[0]?.artist || "Wer dir den Link geschickt hat,"} sieht dann, dass du zugehört hast.</p>`, "Weiter", (f) => { store.set("name", f.get("n").trim()); render(); }, false, "Ohne Namen");
}
function listened({ song: s }) {
  if (s.vote) return;
  const l = store.get("recent", []).filter((x) => x.id !== s.id);
  store.set("recent", [{ id: s.id, token: s.link?.token, title: s.title, artist: s.artist || s.by || "", at: Date.now() }, ...l].slice(0, 50));
  if (s.link && !mine(s.link.token)) call("share_listen", { ...s.link, song: s.id, name: store.get("name", "") }, true).catch(() => {});
}

// Hörkurve anzeigen: wie viele an jeder Stelle noch zuhören, wo sie aufhören und was sie nochmal hören
const curves = new Map(); // je Version, vom Server
let curveList = null; // Übersicht über alle eigenen Songs (aktuelle Version)
const curveRedraw = () => { render(); drawPlayer(); };
function curveOf(v) {
  const c = curves.get(v.id);
  if (c === undefined) { curves.set(v.id, null); call("curve", { version: v.id }).then((d) => { curves.set(v.id, d); curveRedraw(); }, () => curves.delete(v.id)); }
  return c;
}
function curveAll() {
  if (curveList === null && api.loggedIn() && lib.songs.length) { curveList = false; call("curves").then((d) => { curveList = d.songs; curveRedraw(); }, () => { curveList = null; }); }
  return curveList || [];
}
// Auswertung: Anteil je Stelle, größter Absprung (innerhalb von etwa 5 % des Songs), meist wiederholte Stelle
function curveStats(c) {
  const share = c.heard.map((h) => h / c.n), more = c.again.map((h) => h / c.n);
  let drop = { i: -1, by: 0 };
  for (let i = 0; i < 95; i++) { const by = share[i] - Math.min(...share.slice(i + 1, i + 6)); if (by > drop.by + 0.001) drop = { i, by }; }
  const rep = more.reduce((b, x, i) => (x > more[b] ? i : b), 0);
  return { share, more, drop: drop.by >= 0.1 ? drop : null, rep: more[rep] >= 0.15 ? rep : -1, end: c.done / c.n };
}
const pct = (x) => Math.round(x * 100) + " %";
function curveSvg(c, st, small = false) {
  const y = (x) => (40 - x * 37).toFixed(2), area = (l) => `M0.5 40 ${l.map((x, i) => `L${i + 0.5} ${y(x)}`).join(" ")} L99.5 40 Z`, line = st.share.map((x, i) => `${i ? "L" : "M"}${i + 0.5} ${y(x)}`).join(" ");
  return html`<svg class="${small ? "spark" : ""}" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="Hörkurve: Anteil der Hörer an jeder Stelle des Songs">
    ${small ? "" : html`<line x1="0" x2="100" y1="${y(0.5)}" y2="${y(0.5)}" class="grid"/>`}<path d="${area(st.share)}" class="heard"/><path d="${area(st.more)}" class="again"/><path d="${line}" class="edge"/>
    ${st.drop ? html`<line x1="${st.drop.i + 1}" x2="${st.drop.i + 1}" y1="0" y2="40" class="mark"/>` : ""}</svg>`;
}
const MIN = 3, NO_CURVE = "Sobald ein paar Leute den Song gehört haben, siehst du hier, an welcher Stelle sie dranbleiben, zurückspulen oder aufhören. Sende ihn oder veröffentliche ihn in Discover. Du selbst zählst nicht mit.";
function curveBody(s, v) {
  const c = curveOf(v);
  if (!c) return html`<p class="muted">Wird geladen …</p>`;
  if (c.n < MIN) return html`<p class="muted">${c.n ? `Erst ${c.n === 1 ? "1 Durchgang" : c.n + " Durchgänge"}. ` : ""}${NO_CURVE}</p>`;
  const d = v.duration || 0, at = (i) => time((i / 100) * d), st = curveStats(c);
  const listen = (i) => html`<button class="link-btn" data-act="mark" data-song="${s.id}" data-v="${v.id}" data-at="${Math.max(0, (i / 100) * d - 3)}">Anhören</button>`;
  const facts = [
    html`<li><b class="num">${pct(st.end)}</b><span>hören bis zum Ende</span></li>`,
    st.drop && html`<li><b class="num">${at(st.drop.i + 1)}</b><span>hier springen ${pct(st.drop.by)} ab (von ${pct(st.share[st.drop.i])} auf ${pct(st.share[st.drop.i] - st.drop.by)})</span>${listen(st.drop.i + 1)}</li>`,
    st.rep >= 0 && html`<li><b class="num">${at(st.rep)}</b><span>${pct(st.more[st.rep])} hören diese Stelle mehrmals</span>${listen(st.rep)}</li>`,
  ].filter(Boolean);
  return html`<figure>${curveSvg(c, st)}<div class="axis num"><span>0:00</span><span>${time(d)}</span></div>
      <figcaption class="keys"><span><i class="k-heard"></i>hören noch zu</span><span><i class="k-again"></i>hören mehrmals</span><span><i class="k-half"></i>die Hälfte</span></figcaption></figure>
    <ul class="facts">${facts}</ul>`;
}
let wantCurve = null; // aus der Übersicht: auf der Songseite gleich zur Hörkurve
addEventListener("click", (e) => { const a = e.target.closest?.("[data-curve]"); if (a) wantCurve = a.dataset.curve; }, true);
function curveHtml(s, v) {
  const c = curveOf(v);
  return html`<section class="curve" id="curve"><div class="sec-head"><h2>Hörkurve</h2>${c?.n ? html`<span class="sub num">${c.n === 1 ? "1 Durchgang" : c.n + " Durchgänge"}${s.versions.length > 1 ? ", " + v.label : ""}</span>` : ""}</div>${curveBody(s, v)}</section>`;
}
// Im großen Player: eigener Reiter für eigene Songs
const curveTab = (s, v) => html`<div class="curve">${curveBody(s, v)}<p style="margin-top:12px"><a class="link-btn" href="#/hoerkurven">Alle Hörkurven</a></p></div>`;
// Kurz gesagt, für Übersicht und Startseite
function curveLine(x) {
  const s = song(x.song), v = s && s.versions.find((y) => y.id === x.version), st = curveStats(x);
  return st.drop ? `${pct(st.end)} bis zum Ende, Absprung bei ${time(((st.drop.i + 1) / 100) * (v?.duration || 0))}` : `${pct(st.end)} hören bis zum Ende`;
}
// Startseite: die Hörkurve des meistgehörten Songs, damit man sie nicht suchen muss
function curveCard() {
  if (!api.loggedIn() || !lib.songs.length) return "";
  const l = curveAll().filter((x) => x.n >= MIN && song(x.song)).sort((a, b) => b.n - a.n), top = l[0];
  if (!top) return html`<section><a class="curve-card empty" href="#/hoerkurven"><span><b>Hörkurve</b><span class="sub">Sieh, an welcher Sekunde Hörer abspringen. Sende einen Song, dann geht es los.</span></span>${icon("wave")}</a></section>`;
  const s = song(top.song);
  return html`<section><a class="curve-card" href="#/hoerkurven"><span style="min-width:0"><b class="cut">Hörkurve: ${s.title}</b><span class="sub cut">${curveLine(top)}${l.length > 1 ? ` · ${l.length} Songs` : ""}</span></span>${curveSvg(top, curveStats(top), true)}</a></section>`;
}

// Hörkurve melden: über den Link (auch Discover) oder als Mitglied einer gemeinsamen Playlist. Eigene Songs zählen nicht.
function curveReport({ song: s, version: v, ...rest }) {
  if (s.vote || s.clip || !navigator.onLine) return;
  const body = { song: s.id, version: v.id, ...rest };
  if (s.link && !mine(s.link.token)) call("share_curve", { ...s.link, ...body }, true).catch(() => {});
  else if (s.team && api.loggedIn()) call("team_curve", body).catch(() => {});
}

// ---------- Kopfzeile ----------
function bar(name, arg, out, sub) {
  const b = (act, ic, label, id = "", more = "") => html`<button class="icon sq" data-act="${act}" data-id="${id}" ${more} aria-label="${label}" title="${label}">${icon(ic)}</button>`;
  const back = (href, label, more = "") => html`<a class="icon sq ${more}" href="${href}" aria-label="${label}" title="${label}">${icon("back")}</a>`;
  let l = out ? back("#/", "Zurück") : html`<a class="brand" href="${guest ? "#s=" + guest.token : "#/"}">iTape</a>`, r = "";
  const root = !guest && !out && { library: "Bibliothek", discover: "Discover", aufgaben: "Rückmeldungen", zuhoerer: "Rückmeldungen", hoerkurven: "Rückmeldungen" }[name], inMenu = root || !guest && !out && ["songs", "likes", "einstellungen"].includes(name); // steht am PC im festen Menü
  if (guest) {
    if (inApp || api.loggedIn() || isSaved() || guest.data?.public) l = back(guest.from ?? (guest.data?.public ? "#/discover" : "#/"), "Zurück");
    if (isSaved()) r = b("saved-menu", "more", "Mehr"); else if (guest.data && !mine() && guest.data.kind !== "vote") r = html`<button class="btn btn-ghost" data-act="keep">In iTape speichern</button>`;
    if (sub && guest.data?.songs.length > 1) l = back("#s=" + guest.token, "Zurück zu " + guest.data.title); }
  else if (!out) {
    if (root) { l = html`<span class="brand narrow" aria-hidden="true">${root}</span>`; r = html`<a class="narrow ${lib.profile ? "my-face" : "icon sq"}" href="#/einstellungen" aria-label="Einstellungen und Konto" title="Einstellungen und Konto">${lib.profile ? face(lib.profile) : icon("set")}</a>`; }
    else l = name === "profil" || name === "statistik" ? back("#/discover", "Zurück zu Discover") : back("#/", "Zurück zur Bibliothek", inMenu ? "narrow" : "");
    if ((name === "song" || name === "playlist") && (name === "song" ? song(arg) : pl(arg))) r = html`${name === "song" || pl(arg).mine !== false ? b("share", "share", "Senden", arg, html`data-kind="${name}"`) : ""}${b(name === "song" ? "menu" : "pl-menu", "more", "Mehr", arg, html`data-here="1"`)}`;
  }
  $("#bar").innerHTML = html`<div>${l}</div><div>${r}</div>`;
  $("#bar").classList.toggle("bare", !!inMenu);
}

// ---------- Veraltete Version ----------
function oldBar() {
  const v = update.outdated(), el = $("#old");
  el.hidden = !v;
  if (v) el.innerHTML = html`<span>Deine iTape-Version ist veraltet (${update.state.now}). Neu ist ${v}.</span><button class="btn" data-act="update-now">Updaten</button>`;
}
async function runUpdate() {
  try { if (!await update.force()) toast(update.outdated() ? "Das Update wird gerade noch verteilt. Versuche es in ein paar Minuten noch einmal." : `iTape ${update.state.now} ist aktuell.`); }
  catch { toast("Das Update ließ sich nicht laden. Prüfe dein Internet und versuche es noch einmal."); }
}

// ---------- Wegweiser ----------
let lastRoute = null, knock = ""; // knock = Party, zu der gerade jemand eingeladen wurde
function render() {
  if (location.hash === "#preis") { store.del("pay"); location.replace("#/einstellungen"); } // Bezahlseite abgebrochen
  if (location.hash === "#update") { location.replace("#/"); toast("iTape sucht nach dem Update."); runUpdate(); }
  const join = location.hash.match(/^#j=([\w-]+)$/);
  if (join) { sessionStorage.setItem("tapes.join", join[1]); if (!api.loggedIn()) toast("Melde dich an, dann kannst du der Playlist beitreten."); location.replace(api.loggedIn() ? "#/" : "#/anmelden"); return; }
  const hash = location.hash.slice(1), share = hash.match(/^s=([\w-]+)(?:\/(.+))?$/);
  const room = hash.match(/^party=([\w-]+)$/);
  if (room) { knock = room[1]; return location.replace(api.loggedIn() ? "#/" : "#/discover"); } // Einladung: normales iTape, darüber die Frage
  if (guest && guest.token !== share?.[1]) { if (P.now()?.song.link?.token === guest.token) away = guest; guest = null; if (!share) background(); }
  if (share && !guest) { guest = { token: share[1], from: lastRoute === null || lastRoute.startsWith("s=") ? null : "#" + (lastRoute || "/") }; openGuest(pass(share[1])); }
  document.body.classList.toggle("guest", !!guest);
  const [, page = "", arg] = hash.split("/"), name = pages[page] ? page : "library", route = hash, out = !guest && name === "anmelden";
  if (out && api.loggedIn()) { location.hash = "#/"; return; }
  const a = document.activeElement;
  // Beim stillen Aktualisieren niemanden beim Tippen unterbrechen
  if (out && route === lastRoute) return;
  if (route === lastRoute && (main.contains(a) && a.matches("input:not([type=file]):not([type=checkbox]), textarea, select") && (a.value || a.id === "q") || name === "hochladen" && !out && !guest)) { if (a.id === "q") $("#list").innerHTML = listHtml(); return drawPlayer(); }
  const cold = $$("#main .icon[aria-pressed=false]").map((b) => b.dataset.act + b.dataset.id); // noch graue Herzen
  bar(name, arg, out, share?.[2]);
  if (out) loginView(arg === "neu");
  else main.innerHTML = guest ? guestView(share[2]) : pages[name](arg);
  if (!guest && !out && name === "hochladen") up.mount();
  document.title = guest?.data?.title || (out ? "Anmelden" : ({ playlist: lib.playlists.find((p) => p.id === arg)?.title, song: song(arg)?.title }[name] ?? { library: "Bibliothek", discover: "Discover", profil: "Profil", statistik: "Statistik", likes: "Lieblingssongs", aufgaben: "Aufgaben", papierkorb: "Papierkorb", verlauf: "Zuletzt gehört", songs: "Alle Songs", hochladen: "Hochladen", einstellungen: "Einstellungen", zuhoerer: "Zuhörer", hoerkurven: "Hörkurven", funktionen: "Alle Funktionen" }[name] ?? "iTape"));
  if (route !== lastRoute) { if (lastRoute !== null) main.focus({ preventScroll: true }); scrollTo(0, 0); closeBig(); closeSheet(); find.close(); }
  const fresh = route !== lastRoute, slug = arg || lib.profile?.slug;
  if (fresh && name !== "songs") filter.q = filter.show = ""; // die Songliste beginnt beim nächsten Mal wieder vollständig
  lastRoute = route;
  mountPromo(); if (fresh) motion.enter(main, route); else motion.again(main);
  if (!fresh) for (const b of $$("#main .icon.on[aria-pressed=true]")) if (cold.includes(b.dataset.act + b.dataset.id)) motion.pop(b.firstElementChild); // Herz springt beim Antippen
  drawSide(); drawPlayer();
  if (knock) { const k = knock; knock = ""; party.door(k); }
  if (guest || out) return;
  const j = api.loggedIn() && sessionStorage.getItem("tapes.join");
  if (j) { sessionStorage.removeItem("tapes.join"); joinList(j); }
  if (name === "discover" && fresh) loadDiscover();
  if ((name === "discover" || name === "statistik") && lib.profile && (fresh || !stats)) loadStats();
  if (name === "profil" && slug && (fresh || person?.slug !== slug)) loadPerson(slug);
}

// ---------- Teilen ----------
const linkOf = (t) => location.href.split("#")[0] + "#s=" + t;
async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Link kopiert."); } catch { prompt("Link kopieren:", text); } }
// Am Handy geht sofort das Teilen-Menü des Geräts auf. Den Link legt die App dabei selbst an.
async function send(kind, id) {
  if (!api.loggedIn() || kind === "playlist" && foreign(id) || !navigator.share || !matchMedia("(pointer: coarse)").matches) return shareSheet(kind, id);
  try {
    let t = lib.shares.find((s) => s.active && s.target === id && !s.public && !s.clipped && !s.vote && !(s.starts > Date.now()))?.token;
    if (!t) { t = (await call("share_create", { kind, target: id })).token; background(); }
    const title = (kind === "song" ? song(id) : pl(id)).title;
    await navigator.share({ title, text: say(kind, title), url: linkOf(t) });
  } catch (e) {
    if (e.name === "AbortError") return;
    if (e.name !== "NotAllowedError") return toast(e.message);
    await reload().catch(() => {}); shareSheet(kind, id); // hat zu lange gedauert: dann eben von Hand
  }
}
const say = (kind, title) => kind === "song" ? `„${title}“ auf iTape` : `Playlist „${title}“ auf iTape`;
const foreign = (id) => pl(id).songs.some((x) => { const o = lookup(x); return o && !song(x) && !o.slug; }); // Songs von anderen, die nicht veröffentlicht sind // sind Songs von anderen dabei?
function shareSheet(kind, id) {
  if (!api.loggedIn()) return needAccount("Zum Teilen brauchst du ein Konto");
  const title = kind === "song" ? song(id)?.title : lib.playlists.find((p) => p.id === id)?.title, list = lib.shares.filter((s) => s.target === id && !s.public);
  const el = openSheet(html`<div class="stack"><h2>${title} teilen</h2>
    ${list.map((s) => html`<div class="share" data-id="${s.id}">${s.active ? html`<button class="linkbox" data-do="copy" title="Link kopieren"><code class="cut">${linkOf(s.token)}</code>${icon("link")}</button>` : html`<code>Link ist ausgeschaltet</code>`}
      ${s.active ? html`<div class="row-btns">${navigator.share ? html`<button class="btn btn-main" data-do="send">${icon("share")}Senden</button>` : ""}<button class="btn ${navigator.share ? "btn-ghost" : "btn-main"}" data-do="copy">Link kopieren</button><button class="btn btn-ghost" data-do="qr">QR-Code</button></div>` : ""}
      <label class="check"><input type="checkbox" data-do="active" ${s.active ? "checked" : ""}>Link eingeschaltet</label>
      ${s.vote ? html`<p><b>Abstimmung:</b> ${voteResult(id, s)}</p>` : html`<label class="check"><input type="checkbox" data-do="download" ${s.download ? "checked" : ""}>Download erlauben</label>`}
      <div class="row-btns"><button class="btn btn-ghost" data-do="pass">${s.locked ? "Passwort ändern" : "Passwort festlegen"}</button><button class="btn btn-ghost" data-do="when">${s.starts > Date.now() ? "Termin ändern" : "Erst ab Termin"}</button><button class="btn btn-danger" data-do="del">Löschen</button></div>
      <p class="small muted">${[s.clipped ? `Ausschnitt ${time(s.clip_from)} bis ${time(s.clip_from + s.clip_len)}` : "", `${s.opens}-mal geöffnet`, s.locked ? "mit Passwort geschützt" : "", s.starts > Date.now() ? "hörbar ab " + when(s.starts) : ""].filter(Boolean).join(", ")}</p></div>`)}
    <div class="share"><div class="row-btns"><button class="btn ${list.length ? "btn-ghost" : "btn-main"}" data-do="new">${list.length ? "Weiteren Link erstellen" : "Link erstellen"}</button>${kind === "song" ? html`<button class="btn btn-ghost" data-do="clip">Ausschnitt teilen</button>${song(id).versions.length > 1 ? html`<button class="btn btn-ghost" data-do="vote">Abstimmen lassen</button>` : ""}` : ""}</div>
      <p class="small muted">Wer den Link hat, kann ohne Konto zuhören und kommentieren. Sonst ist nichts von dir sichtbar.${kind === "playlist" && foreign(id) ? " Songs von anderen sind nur dabei, wenn sie in Discover veröffentlicht sind." : ""}</p></div></div>`);
  const again = () => shareSheet(kind, id);
  el.onclick = async (e) => {
    const b = e.target.closest("button[data-do]"), s = lib.shares.find((x) => x.id === b?.closest(".share").dataset.id), d = b?.dataset.do;
    if (!b) return;
    if (d === "copy") return copy(linkOf(s.token));
    if (d === "send") return navigator.share({ title, text: say(kind, title), url: linkOf(s.token) }).catch(() => {});
    if (d === "pass") return form("Passwort für den Link", html`${field("Passwort", "p")}<p class="small muted">Leer lassen, um den Schutz zu entfernen.</p>`, "Speichern", async (f) => { await act("share_update", { id: s.id, password: f.get("p") }); setTimeout(again); });
    if (d === "clip") return clipForm(id);
    if (d === "vote") return voteForm(id);
    if (d === "qr") {
      const q = openSheet(html`<div class="stack"><h2>QR-Code</h2><div class="qrbox"></div><p class="small muted">Mit der Handy-Kamera scannen öffnet den Link.</p><button class="btn btn-ghost" data-back>Zurück</button></div>`);
      q.onclick = null; q.onchange = null;
      $(".qrbox", q).innerHTML = qr.svg(linkOf(s.token), "QR-Code für " + title); // nur selbst erzeugte Zeichen
      $("[data-back]", q).onclick = again; return;
    }
    if (d === "when") return form("Erst ab einem Termin hörbar", html`<label class="field"><span>Datum und Uhrzeit</span><input type="datetime-local" name="d" value="${s.starts > Date.now() ? inputTime(s.starts) : ""}"></label>
      <p class="small muted">Bis dahin sehen alle mit dem Link nur den Titel und einen Countdown. Leer lassen, damit der Link sofort geht.</p>`, "Speichern", async (f) => {
      const ms = f.get("d") ? new Date(f.get("d")).getTime() : null;
      if (ms && ms < Date.now()) throw new Error("Der Termin liegt in der Vergangenheit.");
      await act("share_update", { id: s.id, from: ms }); setTimeout(again);
    });
    if (d === "del") return form("Link löschen?", html`<p class="muted">Er funktioniert dann für niemanden mehr.</p>`, "Löschen", async () => { await act("share_delete", { id: s.id }); setTimeout(again); }, true);
    b.disabled = true;
    try { await act("share_create", { kind, target: id }); again(); } catch (x) { toast(x.message); b.disabled = false; }
  };
  el.onchange = async (e) => { const d = e.target.dataset.do; if (!d) return; const on = e.target.checked; try { await act("share_update", { id: e.target.closest(".share").dataset.id, [d]: on }); } catch (x) { toast(x.message); } again(); };
}

const when = (ms) => new Date(ms).toLocaleString("de-DE", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " Uhr";
const inputTime = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
// Nur ein Teil des Songs: Die App schneidet ihn selbst heraus, der Link bekommt nur diese kurze Datei.
function clipForm(id) {
  const s = song(id), v = currentOf(s), at = P.now()?.song.id === id ? Math.floor(P.position()) : 0;
  form("Ausschnitt teilen", html`<p class="muted">Wer den Link bekommt, hört nur diesen Teil. Der ganze Song bleibt bei dir.</p>
    <div class="clipbar">${field("Ab (Minute:Sekunde)", "a", time(at), html`inputmode="numeric" pattern="[0-9]{1,3}:[0-5][0-9]" required`)}<label class="field"><span>Länge</span><select name="l">${[15, 30, 45, 60, 90].map((n) => html`<option value="${n}" ${n === 30 ? "selected" : ""}>${n} Sekunden</option>`)}</select></label></div><div class="prog"><i></i></div>`, "Link erstellen", async (f) => {
    const [m, sec] = f.get("a").split(":").map(Number), from = m * 60 + sec, bar = $("#sheet .prog");
    if (from >= v.duration - 1) throw new Error(`Der Song ist nur ${time(v.duration)} lang.`);
    const src = offline.saved.has(v.id) ? await offline.get(v.id) : await fetch(api.full(v.url)).then((r) => { if (!r.ok) throw new Error("Der Song ließ sich nicht laden."); return r.blob(); }, () => { throw new Error("Keine Verbindung zum Internet."); });
    const c = await up.cutClip(src, from, +f.get("l"), (p) => bar?.style.setProperty("--p", p * 80 + "%"));
    const path = await api.upload("clip", c.blob, "mp3", (p) => bar?.style.setProperty("--p", 80 + p * 20 + "%"));
    await act("share_create", { kind: "song", target: id, clip: path, clip_from: from, clip_len: c.len, clip_peaks: c.peaks });
    setTimeout(() => shareSheet("song", id));
  });
}

// ---------- Aktionen ----------
// Woher die Songs kommen, steht im großen Player ganz oben
const listName = (list) => ({ lib: "Alle Songs", all: guest ? guest.data?.title : "Alle Songs", new: "Neueste Songs", liked: "Lieblingssongs", recent: "Zuletzt gehört", public: "Discover", top: "Beliebt", person: person?.name })[list] ?? pl(list)?.title ?? "";
const queueFor = (list, id) => {
  const from = (q) => Object.assign(q, { from: listName(list) });
  if (lists[list]) { const l = lists[list].filter(lookup); return [from(l.map((x) => ({ song: x }))), Math.max(0, l.indexOf(id))]; }
  const ids = list === "lib" ? visible().map((s) => s.id) : list === "all" ? songs().map((s) => s.id) : list === "one" ? [id] : list === "new" ? newest().map((s) => s.id) : lib.playlists.find((p) => p.id === list)?.songs ?? [id];
  return [from(ids.filter(lookup).map((x) => ({ song: x }))), Math.max(0, ids.filter(lookup).indexOf(id))];
};
const pl = (id) => lib.playlists.find((p) => p.id === id);
const fav = (s) => tryAct("song_update", { id: s.id, fav: !s.fav }, s.fav ? "Kein Lieblingssong mehr." : api.loggedIn() ? "In „Lieblingssongs“. Wird für offline gespeichert." : "In „Lieblingssongs“.");

async function leave() {
  await push.off().catch(() => {});
  P.stop(); api.logout(); store.del("lib"); store.del("pay"); store.del("pw"); store.del("recent"); sessionStorage.clear(); lib = EMPTY; away = stats = null; loaded = false;
  await offline.clear(); location.hash = "#/"; await reload(); render();
}

function navHtml() {
  const p = lib.plan ?? {}, tasks = openTasks(), n = lib.songs.length, at = location.hash || "#/", feed = FEED.some(([k]) => at.startsWith("#/" + k)), num = (x) => x ? html`<span class="nav-n num">${x}</span>` : "";
  const go = [["lib", "Bibliothek", "#/"], ["list", "Alle Songs", "#/songs", num(n)], ["heart", "Lieblingssongs", "#/likes", num(favCount())], ["globe", "Discover", "#/discover"], ["say", "Rückmeldungen", "#/aufgaben", tasks ? html`<span class="nav-n hot num" title="${tasks === 1 ? "1 offene Aufgabe" : tasks + " offene Aufgaben"}">${tasks}</span>` : "", feed]];
  const list = (x) => html`<a href="#/playlist/${x.id}" ${at === "#/playlist/" + x.id ? html`aria-current="page"` : ""}>${mosaic(x)}<span class="cut">${x.title}</span></a>`, own = lib.playlists.filter((x) => !KIND[x.kind]), proj = projects();
  return html`<button class="nav-find" data-act="search">${icon("search")}<span>Suchen</span><kbd>Strg K</kbd></button>
    <div class="nav-scroll"><nav aria-label="Hauptmenü">${go.map(([ic, t, h, end, on]) => html`<a href="${h}" ${at === h || on ? html`aria-current="page"` : ""}>${icon(ic)}<span class="cut">${t}</span>${end}</a>`)}
        <button data-act="party">${icon("people")}<span class="cut">${P.party() ? "Party und Leute" : lib.party ? "Zurück zur Party" : "Party starten"}</span></button></nav>
      <div class="lists"><h2>Playlists</h2>${own.map(list)}<button data-act="pl-new"><span class="cover">${icon("plus")}</span>Neue Playlist</button></div>
      ${proj.length ? html`<div class="lists"><h2>Projekte</h2>${proj.map(list)}</div>` : ""}</div>
    <a class="plan-line" href="#/einstellungen" ${at === "#/einstellungen" ? html`aria-current="page"` : ""} aria-label="Einstellungen und Konto"><span style="min-width:0"><b class="cut">${lib.profile?.name || (api.loggedIn() ? api.email() : "Ohne Konto")}</b><span class="sub cut">${p.boss ? "Besitzer" : `${p.abo ? "Abo aktiv" : "Gratis"}, ${n} von ${p.limit ?? 20} Songs`}</span></span>${icon("set")}</a>`;
}
// Breite Bildschirme: Menü fest links. Sonst: Leiste unten, wo der Daumen hinkommt.
const sideEl = $("#side");
let sideNow = "";
function drawSide() {
  const on = !$(".login") && (!guest || api.loggedIn()), h = on ? String(html`<div class="nav-top"><a class="brand" href="#/">iTape</a><button class="icon sq" data-act="add" aria-label="Hinzufügen" title="Hinzufügen">${icon("plus")}</button></div>${navHtml()}`) : "";
  document.body.classList.toggle("has-side", on);
  drawTabbar(on);
  if (h !== sideNow) { sideNow = h; const y = $(".nav-scroll", sideEl)?.scrollTop ?? 0, was = $("[aria-current]", sideEl)?.getBoundingClientRect(); sideEl.innerHTML = h; if (h) $(".nav-scroll", sideEl).scrollTop = y; motion.glide($("[aria-current]", sideEl), was, "::before"); }
}
const tabbar = $("#tabbar");
let tabsNow = "";
function drawTabbar(on) {
  const at = location.hash.split("/")[1] ?? "", tasks = openTasks(), feed = FEED.some(([k]) => k === at), disc = ["discover", "profil", "statistik"].includes(at), lib_ = !feed && !disc && !["einstellungen", "hochladen", "funktionen"].includes(at);
  const tab = (href, ic, t, now, end = "") => html`<a href="${href}" ${now ? html`aria-current="page"` : ""}><span class="ic">${icon(ic)}${end}</span>${t}</a>`;
  const h = on ? String(html`<div>${tab("#/", "lib", "Bibliothek", lib_)}<button data-act="search"><span class="ic">${icon("search")}</span>Suchen</button></div>
    <button class="plus" data-act="add" aria-label="Hinzufügen">${icon("plus")}</button>
    <div>${tab("#/aufgaben", "say", "Rückmeldungen", feed, tasks ? html`<span class="nav-n hot num" aria-label="${tasks === 1 ? "1 offene Aufgabe" : tasks + " offene Aufgaben"}">${tasks > 99 ? "99+" : tasks}</span>` : "")}${tab("#/discover", "globe", "Discover", disc)}</div>`) : "";
  if (h === tabsNow) return;
  const moved = tabsNow && $("[aria-current]", tabbar)?.getAttribute("href");
  tabsNow = h; tabbar.hidden = !on; tabbar.innerHTML = h;
  const now = $("[aria-current]", tabbar);
  if (now && moved !== now.getAttribute("href")) motion.pop($("svg", now), 0.8);
}
for (const el of [sideEl, tabbar]) el.addEventListener("click", (e) => {
  const a = e.target.closest("a");
  if (!a) return;
  up.into(null);
  if (a.hash === (location.hash || "#/")) scrollTo({ top: 0, behavior: still.matches ? "instant" : "smooth" }); // noch einmal antippen: nach oben
});

const actions = {
  async "abo-buy"(d, el) {
    el.disabled = true;
    try { const o = await api.checkout(); await call("plan_order", { id: o.id }); store.set("pay", Date.now()); location.href = o.url; } catch (e) { toast(e.message); }
    el.disabled = false;
  },
  sale: (d) => d.on
    ? form("Verkauf starten?", html`<p class="muted">Ab dann kann jeder das Abo für 3,99 € im Monat kaufen. Dafür muss dein Supabase auf Pro stehen, der Gratis-Speicher reicht nicht für 100 Songs je Kunde.</p>
      <label class="check"><input type="checkbox" required>Ich habe Supabase Pro</label>`, "Verkauf starten", async () => { await act("sale_set", { on: true }); toast("Der Verkauf läuft."); })
    : form("Verkauf beenden?", html`<p class="muted">Niemand kann mehr ein neues Abo kaufen. Laufende Abos bleiben.</p>`, "Verkauf beenden", () => act("sale_set", { on: false }), true),
  "abo-key": () => form("Schlüssel einlösen", field("Schlüssel", "k", "", html`placeholder="IT-…" required`), "Freischalten", async (f) => { await act("plan_key", { key: f.get("k") }); toast("100 Songs sind freigeschaltet."); }),
  "abo-portal": () => call("plan_portal").then((d) => { location.href = d.url; }, (e) => toast(e.message)),
  "account-del": () => form("Konto löschen?", html`<p class="muted">Alle deine Songs, Playlists und Teilen-Links werden endgültig gelöscht.</p>`, "Endgültig löschen", async () => { await call("account_delete"); await leave(); toast("Dein Konto ist gelöscht."); }, true),
  toggle: P.toggle, next: P.next, prev: P.prev, big: openBig, small: closeBig,
  "song-tab"(d) {
    const l = $$("#main .song-seg button"), a = l.findIndex((b) => b.matches("[aria-selected=true]")), b = l.findIndex((x) => x.dataset.tab === d.tab), was = l[a]?.getBoundingClientRect();
    if (a === b) return;
    songTab = d.tab; l.forEach((x, i) => x.setAttribute("aria-selected", i === b));
    for (const p of $$("#main .pane")) { p.hidden = p.dataset.pane !== d.tab; if (!p.hidden) motion.pane(p, Math.sign(b - a)); }
    motion.glide(l[b], was, "::after"); l[b].scrollIntoView({ block: "nearest", inline: "nearest" });
  },
  tab: (d) => setTab(d.tab), jump: (d) => P.jump(+d.i), unqueue: (d) => P.removeAt(+d.i),
  "mode-shuffle"() { if (P.party()) return P.setShuffle(true); P.setShuffle(!P.state.shuffle); toast(P.state.shuffle ? "Zufällige Reihenfolge an." : "Zufällige Reihenfolge aus."); },
  "mode-repeat"() { const n = { off: "all", all: "one", one: "off" }[P.state.repeat]; P.setRepeat(n); toast({ off: "Wiederholen aus.", all: "Alle Songs werden wiederholt.", one: "Dieser Song wird wiederholt." }[n]); },
  ver: (d) => P.switchVersion(d.v),
  mark(d) { if (P.now()?.version.id === d.v) P.seek(+d.at); else P.play([{ song: d.song, version: d.v }], 0, +d.at); },
  ab: () => toast(abTap()),
  rate: () => toast(nextRate()),
  mute,
  // „Mehr“ im großen Player: am Handy zuerst das, was oben und unten keinen Platz hat
  "big-menu"(d) {
    if (!matchMedia("(max-width: 899px)").matches) return actions.menu(d);
    const s = lookup(d.id), pt = P.party(), own = !s.link && !s.team, z = P.sleeping(), l = P.getLoop();
    menu(s.title, [
      own && { label: "Senden", run: () => send("song", s.id) },
      { label: pt ? "Party und Leute" : "Party starten", run: () => actions.party() },
      !pt && { label: "Schlaf-Timer" + (z ? (z === "end" ? ": nach diesem Song" : `: noch ${z} Min.`) : ""), run: () => actions.timer() },
      !pt && { label: l ? "A-B-Schleife aus" : abStart() !== null ? "A-B-Schleife: B setzen" : "A-B-Schleife: hier beginnen", run: () => actions.ab() },
      !pt && { label: rateText(), run: () => menu("Tempo", P.rates.map((r) => ({ label: String(r).replace(".", ",") + "×" + (r === 1 ? " (normal)" : "") + (r === P.settings.rate ? " ✓" : ""), run: () => { P.setRate(r); toast(rateText()); } }))) },
      own && api.loggedIn() && { label: "Hörkurve", run: () => setTab("curve") },
      { label: "Mehr zum Song", run: () => actions.menu(d) }]);
  },
  go: (d) => { location.hash = d.h; },
  task(d, el) { const on = el.getAttribute("aria-pressed") !== "true"; tryAct("comment_done", { id: d.id, done: on }, on ? "Erledigt." : "Wieder offen."); },
  // Lob oder Aufgabe: im Konto gespeichert. Kennt der Server das noch nicht, merkt es sich dieses Gerät.
  async praise(d) {
    const on = !!d.on, c = lib.songs.flatMap((s) => s.comments).find((x) => x.id === d.id);
    if (!c) return;
    try { await call("comment_praise", { id: d.id, praise: on }); const l = store.get("praise", {}); if (d.id in l) { delete l[d.id]; store.set("praise", l); } }
    catch (e) { if (e.status !== 404) return toast(e.message); store.set("praise", { ...store.get("praise", {}), [d.id]: on }); }
    c.praise = on; render(); toast(on ? "Als Lob gemerkt, keine Aufgabe mehr." : "Steht jetzt bei deinen Aufgaben.");
  },
  marks: (d) => marksSheet(d.id, d.v),
  "lyr-add": (d) => { const s = lookup(d.id); form("Songtext hinzufügen", html`<label class="field"><span>Songtext (sehen alle, die den Song hören)</span><textarea name="lyrics" rows="10" required></textarea></label><p class="small muted">Eine Zeile pro Zeile. Danach kannst du ihn mit dem Song synchronisieren. Texte mit Zeitangaben wie [0:12] laufen sofort mit.</p>`, "Speichern", async (f) => { await act("song_update", { id: s.id, lyrics: f.get("lyrics") }); if (!parseLyrics(f.get("lyrics")).synced) setTimeout(() => syncLyrics(s.id), 300); }); },
  "lyr-sync": (d) => syncLyrics(d.id),
  "lyr-edit": (d) => lyricsEditor(d.id),
  "trash-back": (d) => tryAct("trash_restore", { id: d.id }, "Der Song ist wieder da."),
  "trash-del": (d) => form(`„${d.t}“ endgültig löschen?`, html`<p class="muted">Das lässt sich nicht rückgängig machen.</p>`, "Endgültig löschen", () => act("trash_delete", { id: d.id }), true),
  "trash-empty": () => form("Papierkorb leeren?", html`<p class="muted">Alle Songs darin werden endgültig gelöscht.</p>`, "Endgültig löschen", () => act("trash_delete", {}), true),
  async vote(d) {
    const cast = async (name) => {
      try { const r = await call("vote_cast", { token: guest.token, password: guest.password, pick: d.k, name }, true); guest.data.picked = r.picked; render(); toast("Danke! Deine Stimme ist gezählt."); } catch (e) { toast(e.message); }
    };
    if (store.get("name")) return cast(store.get("name"));
    form("Wie heißt du?", html`${field("Dein Name", "n", "", html`maxlength="40" required`)}<p class="small muted">Damit jede Person nur einmal zählt.</p>`, "Abstimmen", async (f) => { store.set("name", f.get("n").trim()); setTimeout(() => cast(f.get("n").trim())); });
  },
  async backup(d, el) {
    const all = $("#zipall")?.checked, z = new Zip(), dirs = new Set(), l = lib.songs;
    let n = 0;
    el.disabled = true;
    try {
      for (const s of l) {
        el.textContent = `Wird gepackt: ${++n} von ${l.length}`;
        const base = clean(s.artist ? `${s.artist} - ${s.title}` : s.title);
        let dir = base, k = 2;
        while (dirs.has(dir.toLowerCase())) dir = `${base} (${k++})`;
        dirs.add(dir.toLowerCase());
        for (const v of all ? s.versions : [currentOf(s)]) await z.add(`${dir}/${clean(s.title)}${s.versions.length > 1 ? " - " + clean(v.label) : ""}.${v.ext}`, offline.saved.has(v.id) ? await offline.get(v.id) : await blobOf(v.url));
        if (s.coverUrl) await blobOf(s.coverUrl).then((b) => z.add(`${dir}/Cover.jpg`, b), () => {});
        await z.add(`${dir}/Infos.txt`, infoText(s));
        if (parseLyrics(s.lyrics).synced) await z.add(`${dir}/${clean(s.title)}.lrc`, s.lyrics); // mitlaufender Songtext für andere Player
      }
      const url = URL.createObjectURL(z.blob()), a = document.createElement("a");
      a.href = url; a.download = `iTape-Sicherung-${new Date().toISOString().slice(0, 10)}.zip`; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 120000);
      toast("Die Sicherung ist fertig.");
    } catch (e) { toast(e.message); }
    el.disabled = false; el.textContent = "Sicherung herunterladen";
  },
  compare(d) { const s = song(d.id); if (P.now()?.song.id !== s.id) P.play([{ song: s.id, version: s.current }]); openBig(); },
  async measure(d, el) {
    const l = unmeasured(); let n = 0, ok = 0;
    el.disabled = true;
    for (const v of l) {
      el.textContent = `Wird gemessen: ${++n} von ${l.length}`;
      try {
        const blob = offline.saved.has(v.id) ? await offline.get(v.id) : await fetch(api.full(v.url)).then((r) => { if (!r.ok) throw new Error(); return r.blob(); });
        const r = await up.measureFile(blob);
        if (r.loud === null) throw new Error();
        await call("version_update", { id: v.id, ...r }); ok++;
      } catch { store.set("nomeasure", [...store.get("nomeasure", []), v.id]); } // geht nicht (z. B. Apple Lossless): nicht noch einmal versuchen
    }
    await reload().catch(() => {}); render(); toast(ok === 1 ? "1 Song gemessen." : ok + " Songs gemessen.");
  },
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
  search: () => find.open(),
  theme(d) { NCTheme.set(d.t); render(); },
  async "update-now"(d, b) { if (b) b.disabled = true; toast("Das Update wird geladen."); await runUpdate(); if (b) b.disabled = false; },
  async update() {
    const l = (await update.notes()).split("\n").map((x) => x.replace(/^- /, "").trim()).filter(Boolean);
    form("iTape " + update.state.next, html`<ul class="news">${l.map((n) => html`<li>${n}</li>`)}</ul>`, "Updaten", update.apply, false, "Später");
  },
  span(d) { span = +d.n; store.set("span", span); render(); },
  "pub-menu": (d) => theirMenu(publicSongs.get(d.id)),
  "to-list": (d) => addTo(lookup(d.id)),
  like: (d) => like(lookup(d.id)),
  genre(d) { genre = d.t; for (const b of $$(".chips button")) b.setAttribute("aria-pressed", b.dataset.t === genre); loadDiscover(); },
  async follow(d) {
    if (!api.loggedIn()) return needAccount("Zum Folgen brauchst du ein Konto");
    const on = !lib.follows?.includes(d.slug);
    try { await call("follow", { slug: d.slug, on }); } catch (e) { return toast(e.message); }
    lib.follows = on ? [...lib.follows ?? [], d.slug] : lib.follows.filter((x) => x !== d.slug);
    if (person?.slug === d.slug) person.followers += on ? 1 : -1;
    render(); toast(on ? `Du folgst jetzt ${d.name}. Neue Songs siehst du oben in Discover.` : `Du folgst ${d.name} nicht mehr.`);
  },
  timer() {
    const now = P.sleeping();
    menu(now === "end" ? "Stoppt nach diesem Song" : now ? `Stoppt in ${now} Min.` : "Schlaf-Timer", [...[15, 30, 45, 60].map((m) => ({ label: m + " Minuten", run: () => { P.sleep(m); toast(`Die Musik stoppt in ${m} Minuten.`); } })),
      { label: "Nach diesem Song", run: () => { P.sleep("end"); toast("Die Musik stoppt nach diesem Song."); } }, now && { label: "Timer aus", run: () => { P.sleep(0); toast("Timer aus."); } }]);
  },
  "profile-edit"() {
    if (!api.loggedIn()) return needAccount("Für ein Profil brauchst du ein Konto");
    const p = lib.profile;
    form(p ? "Profil bearbeiten" : "Profil erstellen", html`${field("Name", "n", p?.name ?? "", html`maxlength="40" required`)}<label class="field"><span>Über dich (freiwillig)</span><textarea name="bio" maxlength="300">${p?.bio ?? ""}</textarea></label>
      <label class="field"><span>Bild (freiwillig)</span><input name="pic" type="file" accept="image/*"></label><p class="small muted">Das alles ist für jeden sichtbar.</p>${p ? html`<p><button type="button" class="btn btn-danger" data-act="profile-del">Profil löschen</button></p>` : ""}`, p ? "Speichern" : "Erstellen", async (f) => {
      const file = f.get("pic"), pic = file?.size ? await api.upload("cover", await up.coverJpg(file), "jpg") : undefined;
      await act("profile_save", { name: f.get("n"), bio: f.get("bio"), pic });
    });
  },
  "profile-del": () => form("Profil löschen?", html`<p class="muted">Deine Songs verschwinden aus Discover. In deiner Bibliothek bleiben sie.</p>`, "Löschen", async () => { await call("profile_delete"); person = found = null; await reload(); location.hash = "#/discover"; render(); }, true),
  "profile-add"() {
    const free = newest().filter((s) => !isPublic(s.id));
    menu("Song veröffentlichen", [{ label: "Neuen Song hochladen", run: () => { up.into({ id: "profil", text: "Für dein Profil" }); location.hash = "#/hochladen"; } }, free.length && { label: "Aus der Bibliothek wählen", run: () => menu("Song auswählen", free.map((s) => ({ label: s.title, run: () => publish([s.id]) }))) }]);
  },
  "profile-send"(d) {
    const url = location.href.split("#")[0] + "#/profil/" + d.slug;
    return navigator.share && matchMedia("(pointer: coarse)").matches ? navigator.share({ title: d.name, text: d.name + " auf iTape", url }).catch(() => {}) : copy(url);
  },
  "profile-report": (d) => report({ slug: d.slug }, d.name),
  "report-menu"(d) {
    const r = lib.reports.find((x) => x.id === d.id), todo = (what, msg) => tryAct("report_do", { id: r.id, what }, msg);
    menu(r.title ?? r.name, [r.token && { label: "Song ansehen", run: () => { location.hash = "#s=" + r.token; } }, { label: "Profil ansehen", run: () => { location.hash = "#/profil/" + r.slug; } }, { label: "Meldung ist erledigt", run: () => todo("done", "Erledigt.") },
      r.token && { label: "Song aus Discover entfernen", bad: true, run: () => form("Song entfernen?", html`<p class="muted">Er lässt sich danach nicht mehr veröffentlichen.</p>`, "Entfernen", () => act("report_do", { id: r.id, what: "song" }), true) },
      { label: r.blocked ? "Profil wieder freigeben" : "Profil sperren", bad: !r.blocked, run: () => todo("profile", r.blocked ? "Profil ist wieder frei." : "Profil ist gesperrt.") }]);
  },
  news: () => openSheet(html`<h2>Neu in dieser Version</h2><ul class="news">${news.map((n) => html`<li>${n}</li>`)}</ul><p style="margin-top:18px"><a class="btn btn-ghost" href="#/funktionen">Alle Funktionen</a></p>`),
  slide: (d) => { held = true; slideTo(+d.i); },
  async push(d, el) {
    el.disabled = true;
    try { if (push.state() === "an") { await push.off(); toast("Mitteilungen sind aus."); } else { await push.on(); toast("Mitteilungen sind an."); } } catch (e) { toast(e.message); }
    el.disabled = false; render();
  },
  add: () => menu("Hinzufügen", [{ label: "Songs hochladen", run: () => { up.into(null); location.hash = "#/hochladen"; } }, { label: "Neue Playlist", run: () => actions["pl-new"]() }, { label: P.party() ? "Party und Leute" : "Party starten", run: () => actions.party() },
    { label: "Geteilten Link öffnen", run: () => form("Geteilten Link öffnen", field("Link einfügen", "l", "", html`required`), "Öffnen", (f) => {
      const t = f.get("l").match(/#s=([\w-]+)/)?.[1];
      if (!t) throw new Error("Das ist kein Link von iTape.");
      location.hash = "#s=" + t;
    }) }]),
  keep() {
    // Auf dem iPhone kennt Safari die App nicht: Der Link muss von Hand hinüber.
    if (!/iPhone|iPad/.test(navigator.userAgent) || api.loggedIn()) return keep().then(() => toast("Liegt jetzt in iTape unter „Geteilt“."), (e) => toast(e.message));
    const el = openSheet(html`<div class="stack"><h2>In iTape speichern</h2><p class="muted">Kopiere den Link und öffne iTape auf deinem Home-Bildschirm. Tippe dort unten auf das Plus und dann auf „Geteilten Link öffnen“.</p>
      <p class="small muted">Noch kein iTape? In Safari auf Teilen tippen, dann auf „Zum Home-Bildschirm“.</p><button class="btn btn-main">Link kopieren</button></div>`);
    $("button.btn-main", el).onclick = () => copy(linkOf(guest.token));
  },
  "saved-menu": () => menu(guest.data?.title || "Geteilt", [{ label: "Aus „Geteilt“ entfernen", bad: true, run: async () => {
    const t = guest.token;
    try { if (api.loggedIn()) await call("share_unsave", { token: t }); } catch (e) { return toast(e.message); }
    store.set("saved", store.get("saved", []).filter((x) => x.token !== t)); setPass(t);
    lib.saved = (lib.saved ?? []).filter((x) => x.token !== t); location.hash = "#/";
  } }]),
  show(d) { filter.show = d.k; drawList(); motion.list($("#list")); $(`#chips [data-k="${d.k}"]`)?.focus({ preventScroll: true }); },
  sort(d) {
    const [by, down] = filter.sort.split("-"), first = d.k === "datum" ? "-" : ""; // beim Datum zuerst das Neueste
    filter.sort = d.k + (by !== d.k ? first : down === undefined ? "-" : ""); store.set("sort", filter.sort);
    drawList(); motion.list($("#list")); $(`#list [data-act=sort][data-k=${d.k}]`)?.focus({ preventScroll: true });
  },
  fav: (d) => fav(lookup(d.id)),
  share: (d) => send(d.kind, d.id),
  "comment-del": (d) => form("Kommentar löschen?", "", "Löschen", () => act("comment_delete", { id: d.id }), true),
  "pebble-toggle": () => pebble.send("toggle"),
  "pebble-next": () => pebble.send("next"),
  "bounce-pick": () => bounce.pick(),
  "bounce-off": () => bounce.off(),
  logout: () => form("Abmelden?", html`<p class="muted">Offline gespeicherte Songs werden von diesem Gerät entfernt.</p>`, "Abmelden", async () => {
    await leave();
  }),

  menu(d) {
    const s = lookup(d.id), inList = d.pl ? placeIn(pl(d.pl), s.id) : [];
    if (s.link || s.team) return theirMenu(s, inList);
    menu(s.title, [
      !d.here && { label: "Senden", run: () => send("song", s.id) },
      { label: "Zu Playlist hinzufügen", run: () => addTo(s) },
      !d.here && { label: "Details und Versionen", run: () => { closeBig(); location.hash = "#/song/" + s.id; } },
      queueItem(s),
      { label: s.fav ? "Aus Favoriten entfernen" : "Favorit, offline speichern", run: () => fav(s) },
      { label: "Stand" + (stageName(s) ? ": " + stageName(s) : " festlegen"), run: () => menu("Stand", [...STAGES, stageName(s) && ["", NO_STAGE]].filter(Boolean).map(([k, t]) => ({ label: t + (k === stageOf(s) ? " ✓" : ""), run: () => { setStage(s.id, k); render(); toast(k ? `„${s.title}“ steht auf ${t}.` : "Der Stand ist entfernt."); } }))) },
      { label: "Link, Passwort und Download", run: () => shareSheet("song", s.id) },
      isPublic(s.id) ? { label: "Nicht mehr veröffentlichen", run: () => unpublish(s.id) } : { label: "In Discover veröffentlichen", run: () => publish([s.id]) },
      ...inList,
      { label: "Angaben bearbeiten", run: () => edit(s) },
      { label: currentOf(s).marks?.length ? "Abschnitte bearbeiten" : "Abschnitte setzen", run: () => marksSheet(s.id, (P.now()?.song.id === s.id && P.now().version.id) || s.current) },
      api.loggedIn() && lib.songs.length > 1 && { label: "Mit anderen Songs zusammenfassen", run: () => mergeSheet(s.id) },
      s.lyrics ? { label: "Songtext bearbeiten", run: () => lyricsEditor(s.id) } : { label: "Songtext hinzufügen", run: () => actions["lyr-add"]({ id: s.id }) },
      { label: "Song löschen", bad: true, run: () => lib.plan?.local
        ? form(`„${s.title}“ löschen?`, html`<p class="muted">Alle Versionen und Kommentare werden endgültig gelöscht.</p>`, "Endgültig löschen", async () => { await act("song_delete", { id: s.id }); if (location.hash.includes(s.id)) location.hash = "#/"; }, true)
        : form(`„${s.title}“ löschen?`, html`<p class="muted">Der Song kommt in den Papierkorb. Dort (Einstellungen → Papierkorb) kannst du ihn 30 Tage lang wiederherstellen. Teilen-Links werden sofort gelöscht.</p>`, "In den Papierkorb", async () => { await act("song_delete", { id: s.id }); if (location.hash.includes(s.id)) location.hash = "#/"; toast("Liegt im Papierkorb."); }, true) },
    ]);
  },
  "v-menu"(d) {
    const s = song(d.id), v = s.versions.find((x) => x.id === d.v);
    menu(v.label, [
      v.id !== s.current && { label: "Als aktuelle Version nehmen", run: () => tryAct("version_update", { id: v.id, current: true }, v.id === s.versions[0].id ? "Das ist jetzt die aktuelle Version." : "Das ist jetzt die aktuelle Version. „Immer die neueste“ ist dafür aus.") },
      { label: v.marks?.length ? "Abschnitte bearbeiten" : "Abschnitte setzen", run: () => marksSheet(s.id, v.id) },
      { label: "Umbenennen", run: () => form("Version umbenennen", field("Name", "l", v.label), "Speichern", (f) => act("version_update", { id: v.id, label: f.get("l") })) },
      s.versions.length > 1 && api.loggedIn() && { label: "Als eigenen Song abtrennen", run: () => splitSheet(s, v) },
      s.versions.length > 1 && { label: "Version löschen", bad: true, run: () => form(`„${v.label}“ löschen?`, html`<p class="muted">Die Datei und ihre Kommentare werden endgültig gelöscht.</p>`, "Endgültig löschen", () => act("version_delete", { id: v.id }), true) },
    ]);
  },
  "merge-hint": (d) => mergeSheet(null, d.key),
  "merge-no": (d) => { store.set("mergeNo", [...store.get("mergeNo", []), d.key].slice(-200)); render(); },
  "pl-new": () => form("Neue Playlist", html`${field("Name", "t")}${projFields()}`, "Erstellen", async (f) => { const r = await act("playlist_save", { title: f.get("t"), songs: [], kind: f.get("kind"), release: relOf(f) }); location.hash = "#/playlist/" + r.id; }),
  "pl-add"(d) {
    const p = pl(d.id);
    menu("Songs hinzufügen", [{ label: "Neue Songs hochladen", run: () => { up.into(p); location.hash = "#/hochladen"; } }, lib.songs.length && { label: "Aus der Bibliothek wählen", run: () => actions["pl-pick"](d) }, { label: "Songs von anderen", run: () => pickOthers(d.id) }]);
  },
  "pl-pick"(d) {
    const p = pl(d.id);
    form("Songs auswählen", html`<div>${lib.songs.map((s) => html`<label class="check"><input type="checkbox" name="s" value="${s.id}" ${p.songs.includes(s.id) ? "checked" : ""}><span class="cut">${s.title}</span></label>`)}</div>`, "Übernehmen", (f) => {
      const on = f.getAll("s"); return act("playlist_save", { id: p.id, title: p.title, songs: [...p.songs.filter((x) => on.includes(x) || !song(x)), ...on.filter((x) => !p.songs.includes(x))] });
    });
  },
  "pl-menu"(d) {
    const p = pl(d.id), who = () => openSheet(html`<h2>Dabei</h2><ul class="rows">${[p.by, ...p.members.map((m) => m.name)].map((n) => html`<li class="who"><b class="cut">${n}</b></li>`)}</ul>`);
    if (p.mine === false) return menu(p.title, [{ label: "Wer ist dabei?", run: who },
      { label: "Umbenennen", run: () => form("Playlist umbenennen", field("Name", "t", p.title), "Speichern", (f) => act("playlist_save", { ...p, title: f.get("t") })) },
      { label: "Playlist verlassen", bad: true, run: () => form(`„${p.title}“ verlassen?`, html`<p class="muted">Deine Songs darin hören die anderen dann nicht mehr.</p>`, "Verlassen", async () => { await act("playlist_delete", { id: p.id }); location.hash = "#/"; }, true) }]);
    menu(p.title, [
      api.loggedIn() && { label: "Freunde einladen", run: () => invite(p) },
      { label: KIND[p.kind] ? "Art und Release-Datum" : "Als Album, EP oder Projekt", run: () => form(p.title, projFields(p), "Speichern", (f) => act("playlist_save", { id: p.id, title: p.title, songs: p.songs, kind: f.get("kind"), release: relOf(f) })) },
      api.loggedIn() && { label: offList(p.id) ? "Nicht mehr offline speichern" : "Offline speichern", run: () => {
        const l = store.get("offlists", []), on = !l.includes(p.id);
        store.set("offlists", on ? [...l, p.id] : l.filter((x) => x !== p.id)); background(); toast(on ? "Die Playlist wird auf diesem Gerät gespeichert." : "Die Playlist ist nicht mehr offline.");
      } },
      { label: "Link, Passwort und Download", run: () => shareSheet("playlist", p.id) },
      { label: "Umbenennen", run: () => form("Playlist umbenennen", field("Name", "t", p.title), "Speichern", (f) => act("playlist_save", { ...p, title: f.get("t") })) },
      { label: "Playlist löschen", bad: true, run: () => form(`„${p.title}“ löschen?`, html`<p class="muted">Die Songs bleiben in deiner Bibliothek.</p>`, "Löschen", async () => { await act("playlist_delete", { id: p.id }); location.hash = "#/"; }, true) },
    ]);
  },
};
function placeIn(p, id) {
  const i = p.songs.indexOf(id), move = (to) => { const l = [...p.songs]; l.splice(i, 1); if (to >= 0) l.splice(to, 0, id); tryAct("playlist_save", { id: p.id, title: p.title, songs: l }); };
  return [i > 0 && { label: "Nach oben", run: () => move(i - 1) }, i < p.songs.length - 1 && { label: "Nach unten", run: () => move(i + 1) }, { label: "Aus Playlist entfernen", run: () => move(-1) }];
}
const isLiked = (id) => (lib.liked ?? []).some((s) => s.id === id);
async function like(s) {
  if (!api.loggedIn()) return needAccount("Dafür brauchst du ein Konto");
  const on = !isLiked(s.id);
  try { await call("like", { token: s.link.token, on }); } catch (e) { return toast(e.message); }
  lib.liked = on ? [s, ...lib.liked ?? []] : lib.liked.filter((x) => x.id !== s.id); take("liked", lib.liked);
  render(); toast(on ? "Gefällt dir. Du findest den Song unter „Lieblingssongs“." : "Gefällt dir nicht mehr.");
}
// Gemeinsame Playlist: Einladungslink, wer dabei ist
async function invite(p) {
  const name = lib.profile?.name || store.get("name", "");
  if (!name) return form("Wie heißt du?", field("So sehen dich die anderen in der Playlist", "n", "", html`maxlength="40" required`), "Weiter", (f) => { store.set("name", f.get("n").trim()); setTimeout(() => invite(p)); });
  let r;
  try { r = await call("playlist_invite", { id: p.id, name }); } catch (e) { return toast(e.message); }
  const url = location.href.split("#")[0] + "#j=" + r.invite, m = p.members ?? [];
  const el = openSheet(html`<div class="stack"><h2>Freunde einladen</h2><p class="muted">Wer den Link öffnet und ein Konto hat, kann in „${p.title}“ Songs hinzufügen, sortieren und entfernen. Eigene Songs, die jemand hineinlegt, hören alle in der Playlist.</p>
    <button class="linkbox" data-do="copy" title="Link kopieren"><code class="cut">${url}</code>${icon("link")}</button>
    <div class="row-btns">${navigator.share ? html`<button class="btn btn-main" data-do="send">${icon("share")}Senden</button>` : ""}<button class="btn ${navigator.share ? "btn-ghost" : "btn-main"}" data-do="copy">Link kopieren</button></div>
    ${m.length ? html`<h2>Dabei</h2><ul class="rows">${m.map((x) => html`<li class="who"><b class="cut">${x.name}</b><button class="btn btn-ghost" data-do="remove" data-id="${x.id}">Entfernen</button></li>`)}</ul>` : ""}
    <div><button class="btn btn-ghost" data-do="renew">Neuen Link erstellen</button><p class="small muted" style="margin-top:8px">Der alte Link gilt dann nicht mehr. Wer schon dabei ist, bleibt dabei.</p></div></div>`);
  el.onclick = async (e) => {
    const b = e.target.closest("[data-do]"), d = b?.dataset.do;
    if (!b) return;
    if (d === "copy") return copy(url);
    if (d === "send") return navigator.share({ title: p.title, text: `Mach mit bei „${p.title}“ auf iTape`, url }).catch(() => {});
    b.disabled = true;
    try { await call("playlist_invite", { id: p.id, renew: d === "renew", remove: d === "remove" ? b.dataset.id : undefined }); await reload(); render(); invite(pl(p.id)); } catch (x) { toast(x.message); b.disabled = false; }
  };
}
async function joinList(t) {
  let p;
  try { p = await call("invite_info", { invite: t }, true); } catch (e) { return toast(e.message); }
  form(`„${p.title}“ beitreten?`, html`<p class="muted">${p.by ?? "Jemand"} lädt dich ein. Ihr könnt dann alle Songs hinzufügen. Was du hineinlegst, hören alle in der Playlist.</p>${field("Dein Name in der Playlist", "n", lib.profile?.name ?? store.get("name", ""), html`maxlength="40" required`)}`,
    "Beitreten", async (f) => { const r = await call("playlist_join", { invite: t, name: f.get("n") }); await reload(); location.hash = "#/playlist/" + r.id; render(); });
}
// In der Party sagt sie selbst, an welcher Stelle der Song gelandet ist
const queueItem = (s) => P.party() ? { label: "Zur Warteschlange hinzufügen", run: () => P.addNext({ song: s.id }) } : { label: "Als Nächstes spielen", run: () => { P.addNext({ song: s.id }); toast("Kommt als Nächstes."); } };
// Menü für Songs, die über einen Link oder Discover kommen
function theirMenu(s, inList = []) {
  const own = lib.songs.some((x) => x.id === s.id), t = s.link?.token;
  menu(s.title, [
    t && !s.clip && { label: "Zu Playlist hinzufügen", run: () => addTo(s) },
    (own || t) && { label: "Song und Kommentare", run: () => { location.hash = own ? "#/song/" + s.id : "#s=" + t + (s.slug ? "" : "/" + s.id); } },
    s.slug && !location.hash.startsWith("#/profil") && { label: "Profil von " + s.by, run: () => { location.hash = "#/profil/" + s.slug; } },
    queueItem(s),
    s.slug && !own && { label: isLiked(s.id) ? "Gefällt mir nicht mehr" : "Gefällt mir", run: () => like(s) },
    ...inList,
    s.slug && { label: "Link kopieren", run: () => copy(linkOf(t)) },
    s.slug && !own && !isSaved(t) && { label: "In iTape speichern", run: () => keep({ token: t, data: { kind: "song", title: s.title, songs: [s] } }).then(() => { toast("Liegt jetzt in iTape unter „Geteilt“."); background(); }, (e) => toast(e.message)) },
    s.slug && (own ? { label: "Nicht mehr veröffentlichen", bad: true, run: () => unpublish(s.id) } : { label: "Melden", bad: true, run: () => report({ token: t }, s.title) }),
  ]);
}
// Song in eine vorhandene (p) oder neue Playlist legen. Bei Songs von anderen prüft der Server, ob der Link noch gilt.
async function putIn(p, s, title) {
  if (!s.link) return act("playlist_save", p ? { ...p, songs: [...p.songs, s.id] } : { title, songs: [s.id] });
  const r = await call("playlist_add", { id: p?.id, title, song: s.id, ...s.link });
  if (s.link.password) setPass(s.link.token, s.link.password);
  if (!p) lib.playlists.unshift({ id: r.id, title, songs: [s.id] });
  if (!guest) { await reload(); render(); }
}
const forOthers = () => needAccount("Für Songs von anderen brauchst du ein Konto");
function addTo(s) {
  if (s.link && !api.loggedIn()) return forOthers();
  menu("Zu Playlist hinzufügen", [...lib.playlists.map((p) => ({ label: p.title, run: () => putIn(p, s).then(() => toast("Hinzugefügt."), (e) => toast(e.message)) })),
    { label: "Neue Playlist", run: () => form("Neue Playlist", field("Name", "t"), "Erstellen", async (f) => { await putIn(null, s, f.get("t")); toast("Hinzugefügt."); }) }]);
}
// Auswahl für eine Playlist: gespeicherte Songs aus „Geteilt“ und alles aus Discover
function pickOthers(id) {
  if (!api.loggedIn()) return forOthers();
  const el = openSheet(html`<div class="stack"><h2>Songs von anderen</h2><input type="search" placeholder="Suchen" aria-label="Suchen" autocomplete="off"><ul class="rows picks"><li class="muted">Wird geladen</li></ul></div>`), input = $("input", el), ul = $(".picks", el);
  let l = [], wait;
  const draw = () => { ul.innerHTML = l.length ? html`${l.map((s, i) => { const on = pl(id).songs.includes(s.id); return html`<li class="row"><button class="open" data-i="${i}" ${on ? "disabled" : ""}>${cover(s)}<span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut">${s.by || s.artist}</span></span><span class="end">${on ? "Hinzugefügt" : icon("plus")}</span></button></li>`; })}` : html`<li class="muted">Nichts gefunden.</li>`; };
  const load = async () => {
    const q = input.value.trim(), d = await call("discover", { q }, true).catch((e) => { toast(e.message); return { songs: [] }; });
    if (q !== input.value.trim() || !ul.isConnected) return;
    const kept = (lib.saved ?? []).filter((s) => s.kind === "song" && s.id && !d.songs.some((x) => x.id === s.id) && (s.title + " " + s.artist).toLowerCase().includes(q.toLowerCase()));
    l = [...kept, ...d.songs].filter((s) => !song(s.id)).map((s) => ({ ...s, link: { token: s.token, password: pass(s.token) } })); draw();
  };
  input.oninput = () => { clearTimeout(wait); wait = setTimeout(load, 300); };
  ul.onclick = async (e) => {
    const b = e.target.closest("[data-i]");
    if (!b) return;
    b.disabled = true;
    try { await putIn(pl(id), l[b.dataset.i]); } catch (x) { toast(x.message); }
    if (ul.isConnected) draw();
  };
  load();
}
const edit = (s) => form("Angaben bearbeiten", html`${field("Titel", "title", s.title)}${field("Künstler", "artist", s.artist)}<label class="field"><span>Songtext (sehen alle, die den Song hören)</span><textarea name="lyrics" rows="6">${plainLyrics(s.lyrics ?? "")}</textarea></label><label class="field"><span>Notizen (siehst nur du)</span><textarea name="notes">${s.notes}</textarea></label>
  <label class="field"><span>Neues Bild</span><input name="cover" type="file" accept="image/*"></label><div class="field"><span>Oder ein Farbverlauf</span>${up.swatches()}</div>${api.loggedIn() ? tagField(s.tag) : ""}`, "Speichern", async (f) => {
  const file = f.get("cover"), pic = file?.size ? await up.coverJpg(file) : f.get("art") !== null ? await art.blob(+f.get("art")) : null, cover = pic ? await api.upload("cover", pic, "jpg") : undefined;
  await act("song_update", { id: s.id, title: f.get("title"), artist: f.get("artist"), notes: f.get("notes"), lyrics: f.get("lyrics") === plainLyrics(s.lyrics ?? "") ? s.lyrics ?? "" : retime(s.lyrics, f.get("lyrics")), cover, tag: f.get("tag") ?? undefined });
});

// ---------- Ereignisse ----------
document.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (b) actions[b.dataset.act]?.(b.dataset, b); });
document.addEventListener("submit", async (e) => {
  if (e.target.id === "unlock") { e.preventDefault(); document.activeElement.blur(); return openGuest(e.target.pass.value); }
  const f = e.target.closest(".say");
  if (!f) return;
  e.preventDefault();
  const t = f.closest(".talk").dataset, at = P.now()?.version.id === t.version ? P.position() : 0, b = $("button", f), body = f.body.value;
  b.disabled = true;
  try {
    const link = lookup(t.song)?.link;
    if (link) { store.set("name", f.name.value); await call("share_comment", { ...link, song: t.song, name: f.name.value, body, at }, true); }
    else await call("comment_add", { version: t.version, body, at, name: song(t.song).artist || lib.profile?.name });
    f.body.value = ""; f.body.blur(); document.activeElement?.blur();
    await reload(); render();
  } catch (x) { toast(x.message); }
  b.disabled = false;
});
// Säule unter dem Finger oder Mauszeiger: Tag und Anzahl stehen über dem Diagramm
for (const ev of ["pointerover", "pointerdown"]) main.addEventListener(ev, (e) => { const p = e.target.closest("[data-point]"); if ($("#point")) $("#point").textContent = p?.dataset.point ?? $("#point").dataset.top; });
let typing;
main.addEventListener("input", (e) => {
  if (e.target.id === "dq") { wanted = e.target.value.trim(); clearTimeout(typing); typing = setTimeout(loadDiscover, 300); }
  if (e.target.id === "q") { filter.q = e.target.value; $("#list").innerHTML = listHtml(); drawPlayer(); }
  if (e.target.id === "sort") { filter.sort = e.target.value; store.set("sort", filter.sort); drawList(); motion.list($("#list")); }
});
main.addEventListener("toggle", (e) => { const d = e.target; if (d.matches?.("details[data-id]")) { if (d.open) openVers.add(d.dataset.id); else openVers.delete(d.dataset.id); } if (d.matches?.("details[data-rv]")) { if (d.open) rowVers.add(d.dataset.rv); else rowVers.delete(d.dataset.rv); } }, true);
main.addEventListener("change", (e) => {
  if (e.target.id === "quality") return up.setQuality(e.target.value);
  if (e.target.dataset.stage) { const id = e.target.dataset.stage, box = e.target.closest(".stage"), keys = e.target.matches(":focus-visible"); if (!keys) e.target.blur(); setStage(id, e.target.value); box.dataset.k = e.target.value; box.firstElementChild.textContent = stageName(song(id)) || NO_STAGE; if ($("#chips")) { drawList(); $(".hint")?.remove(); if (keys) $(`#list [data-stage="${id}"]`)?.focus({ preventScroll: true }); } return; }
  if (e.target.id === "auto") { const on = e.target.checked; return tryAct("song_update", { id: e.target.dataset.id, auto: on }, on ? "Ab jetzt ist immer die neueste Version die aktuelle." : "Die aktuelle Version bleibt jetzt fest."); }
  if (e.target.id === "norm") return P.set("norm", e.target.checked);
  if (e.target.id === "fade") return P.set("fade", +e.target.value);
  if (e.target.id === "bouncenew") return bounce.setMakeNew(e.target.checked);
  if (e.target.id === "weekly") { const on = e.target.checked; return call("prefs_save", { weekly: on }).then(() => { lib.weekly = on; toast(on ? "Wochenrückblick an." : "Wochenrückblick aus."); }, (x) => toast(x.message)); }
  if (e.target.id !== "newver" || !e.target.files[0]) return;
  const file = e.target.files[0], s = song(e.target.dataset.id), ready = up.prepare(file); ready.catch(() => {});
  e.target.value = "";
  form("Neue Version von „" + s.title + "“", html`${field("Name", "l", "Version " + (s.versions.length + 1))}<p class="small muted">${file.name}</p><div class="prog"><i></i></div>`, "Hochladen", async (f) => {
    const r = await ready, bar = $("#sheet .prog");
    const path = await api.upload("audio", r.blob, r.ext, (p) => bar?.style.setProperty("--p", p * 100 + "%"), { version: true });
    await act("version_add", { song: s.id, label: f.get("l"), path, size: r.blob.size, duration: r.duration, peaks: r.peaks, tone: r.tone, bpm: r.bpm, loud: r.loud });
    toast(s.auto === false ? "Neue Version ist da. Die aktuelle Version bleibt, wie du sie gewählt hast." : "Neue Version ist da und ist jetzt die aktuelle.");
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
document.addEventListener("visibilitychange", () => { if (!document.hidden) update.check(); if (!document.hidden && (Date.now() - loadedAt > 120000 || Date.now() - store.get("pay", 0) < 3600000) && (!guest || guest.data)) background(); });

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
P.setup({ lookup, refresh: reload, notify: () => { drawPlayer(); drawSide(); }, tick, listened, report: curveReport });
setCurveTab(curveTab); setListSongs((p) => p.songs.map(lookup).filter(Boolean));
const hashTo = (h) => { if (location.hash === h) closeBig(); location.hash = h; };
find.setup({
  lib: () => lib, ready: () => !$(".login") && (!guest || api.loggedIn()),
  recent: () => { const l = store.get("recent", []).map((x) => lookup(x.id)).filter(Boolean); return l.length ? l : newest(); },
  play(id, { at = 0, version } = {}) {
    const s = lookup(id), now = P.now(), same = now?.song.id === id && (!version || now.version.id === version);
    if (same) { if (at) P.seek(at); else if (!P.state.playing) P.toggle(); return openBig(); }
    const all = newest().map((x) => ({ song: x.id })), i = all.findIndex((x) => x.song === id);
    if (version && version !== s.current && i >= 0) all[i].version = version;
    if (i < 0) P.play([{ song: s.id, version }], 0, at); else P.play(Object.assign(all, { from: "Alle Songs" }), i, at);
    if (at) openBig(); // Songtextzeile oder Kommentar gesucht: gleich die Stelle zeigen
  },
  open: (id) => hashTo("#/song/" + id), go: hashTo,
  discover(q) { wanted = q; if (location.hash === "#/discover") { render(); loadDiscover(); } else hashTo("#/discover"); },
  commands: () => [
    { icon: "up", label: "Song hochladen", sub: "Oder Datei ins Fenster ziehen", words: "upload neu hinzufügen datei", top: 1, run: () => { up.into(null); hashTo("#/hochladen"); } },
    { icon: "list", label: "Neue Playlist", sub: "Leere Playlist anlegen", words: "liste erstellen", top: 1, run: () => actions["pl-new"]() },
    { icon: "people", label: P.party() ? "Party und Leute" : "Party starten", sub: "Gemeinsam hören", words: "zusammen freunde", top: 1, run: () => actions.party() },
    { icon: "clock", label: "Zuletzt gehört", sub: "Verlauf auf diesem Gerät", words: "verlauf history", run: () => hashTo("#/verlauf") },
    { icon: "tasks", label: "Offene Aufgaben", sub: "Rückmeldungen", words: "kommentare feedback rückmeldungen todo lob", run: () => hashTo("#/aufgaben") },
    api.loggedIn() && { icon: "people", label: "Zuhörer", sub: "Rückmeldungen", words: "wer hört wiedergaben", run: () => hashTo("#/zuhoerer") },
    api.loggedIn() && { icon: "wave", label: "Hörkurven", sub: "Rückmeldungen", words: "absprung statistik", run: () => hashTo("#/hoerkurven") },
    api.loggedIn() && { icon: "trash", label: "Papierkorb", sub: "Gelöschte Songs", words: "gelöscht wiederherstellen", run: () => hashTo("#/papierkorb") },
    { icon: "moon", label: NCTheme.get() === "light" ? "Dunkles Design" : "Helles Design", sub: "Aussehen", words: "hell dunkel theme farbe", run: () => actions.theme({ t: NCTheme.get() === "light" ? "dark" : "light" }) },
    { icon: "set", label: "Einstellungen", sub: "Konto, Wiedergabe, Aussehen", words: "optionen konto abo", run: () => hashTo("#/einstellungen") },
    { icon: "list", label: "Alle Funktionen", sub: "Was iTape kann", words: "hilfe anleitung", run: () => hashTo("#/funktionen") }].filter(Boolean),
});
setHeart((s) => !s.link && !s.team ? { act: "fav", on: s.fav, label: s.fav ? "Kein Lieblingssong mehr" : "Lieblingssong, offline speichern" }
  : s.slug && !lib.songs.some((x) => x.id === s.id) ? { act: "like", on: isLiked(s.id), label: isLiked(s.id) ? "Gefällt mir nicht mehr" : "Gefällt mir" } : null);
Object.assign(actions, party.actions); party.setup({ lib: () => lib, lookup, copy, render, needAccount });
addEventListener("toggle", (e) => { const g = e.target.dataset?.g; if (g) openFeat[e.target.open ? "add" : "delete"](+g); }, true);
setPebbleLookup((id) => lib.songs.find((s) => s.id === id));
pebble.setup((fresh) => { if (fresh && P.state.playing) P.toggle(); drawPlayer(); }); // nie zwei Songs gleichzeitig
bounce.setup({ lib: () => lib, reload: async () => { await reload(); render(); }, changed: () => { if (location.hash === "#/einstellungen") render(); } });
up.onDone(async (all, ids, target) => {
  await reload();
  const p = target && pl(target);
  if (p) await call("playlist_save", { id: p.id, title: p.title, songs: [...p.songs, ...ids] }).then(reload, (e) => toast(e.message));
  if (all && target === "profil") { location.hash = "#/profil"; return setTimeout(() => publish(ids), 400); } // nach dem Seitenwechsel, der offene Blätter schließt
  if (all && location.hash.startsWith("#/hochladen")) location.hash = p ? "#/playlist/" + p.id : "#/"; else render();
});
await offline.init().catch(() => {});
render(); party.resume();
if (!guest) background();
if (api.loggedIn()) push.renew();
splash();
// Ein geteilter Link landet im schon offenen App-Fenster
window.launchQueue?.setConsumer((p) => { const h = p.targetURL && new URL(p.targetURL).hash; if (/^#(s=|party=|\/profil\/)/.test(h)) location.hash = h; });
update.init(() => { oldBar(); if (update.ready() || location.hash === "#/einstellungen") render(); }).catch(() => {});
