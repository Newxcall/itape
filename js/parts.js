// Bausteine, die auf mehreren Seiten vorkommen: Cover, Wellenform, Kommentare, Mini-Player und großer Player.
import { full } from "./api.js";
import * as art from "./art.js";
import * as P from "./player.js";
import * as pebble from "./pebble.js";
import { $, $$, html, icon, time, store } from "./util.js";
import * as motion from "./motion.js";

const bars = (peaks, w = 2, gap = 1) => peaks.map((p, i) => `M${i * (w + gap)} ${50 - p / 2}h${w}v${p}h-${w}z`).join("");

// Ohne Bild bekommt jeder Song seinen eigenen Farbverlauf.
export const picture = (song) => song?.coverUrl ? full(song.coverUrl) : art.url(art.of(song?.id));
export const cover = (song, big = false) => html`<span class="cover"><img src="${picture(song)}" alt="" ${big ? "" : "loading=lazy"}></span>`;

// Playlist: die ersten vier verschiedenen Cover als Mosaik. Sind es weniger, das erste.
let lookupList = () => [];
export const setListSongs = (fn) => { lookupList = fn; };
export function mosaic(list) {
  const l = lookupList(list), pics = [...new Set(l.slice(0, 24).map(picture))].slice(0, 4);
  return pics.length < 4 ? cover(l[0]) : html`<span class="cover four">${pics.map((x) => html`<img src="${x}" alt="" loading="lazy">`)}</span>`;
}

// Jeder Name hat seine feste Farbe, auf der Welle und in der Kommentarliste
const HUES = ["#f0b27a", "#8fc7ea", "#d59cf0", "#8fd6a2", "#f2a0b5", "#e8cf6f"];
const hue = (name) => HUES[[...String(name).toLowerCase()].reduce((a, c) => (a * 31 + c.codePointAt(0)) % 9973, 7) % HUES.length];
const letter = (name) => ([...String(name).trim()][0] ?? "?").toUpperCase();

// Lob oder Aufgabe? Eigene Wahl zählt zuerst, sonst entscheidet der Text: gelobt und nichts gewünscht = Lob.
const GOOD = new Set("super geil mega nice krass stark perfekt perfekte hammer liebe love lieb feier feiere fire top toll schön schöne schöner wunderschön klasse genial gänsehaut ohrwurm killer cool bombe fett wow banger sick great amazing dope gut beste bester bestes lieblingssong lieblingsstelle weltklasse stabil heftig".split(" "));
const WISH = new Set("aber nur leiser lauter leise laut weniger mehr weg raus zu etwas bisschen bissl kürzer länger anders ändern änder nochmal fehlt fehlen statt ohne nicht nich kein keine keinen sollte sollten könnte könnten würde wäre muss müsste mach machen vielleicht dumpf hell dünn schief unsauber knackt knackst rauscht clipt prüfen tauschen kürzen schneiden runter hoch höher tiefer schneller langsamer besser too more less but".split(" "));
export function isPraise(c) {
  const own = c.praise ?? store.get("praise", {})[c.id];
  if (typeof own === "boolean") return own;
  const w = c.body.toLowerCase().match(/\p{L}+/gu) ?? [];
  return !c.body.includes("?") && !w.some((x) => WISH.has(x)) && (w.some((x) => GOOD.has(x)) || /so lassen/i.test(c.body) || /[\u2764\u{1F525}\u{1F60D}\u{1F44F}\u{1F64C}\u{1F4AF}\u{1F929}\u{1F970}\u{1F44D}]/u.test(c.body));
}
export const isTask = (c) => !c.done && !isPraise(c);

export function wave(song, v, marks = true) {
  const p = v.peaks.length ? v.peaks : Array(140).fill(12), d = bars(p), box = `0 0 ${p.length * 3 - 1} 100`;
  const svg = (c) => html`<svg class="${c}" viewBox="${box}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  return html`<div class="wave" data-song="${song.id}" data-version="${v.id}" data-len="${v.duration}" role="slider" tabindex="0" aria-label="Stelle im Song" aria-valuemin="0" aria-valuemax="${Math.round(v.duration)}" aria-valuenow="0">
    ${svg("")}${svg("done")}${marks && v.duration ? song.comments.filter((c) => c.version === v.id).map((c) => html`<i style="left:${Math.min(100, (c.at / v.duration) * 100)}%;--c:${hue(c.name)}" data-at="${c.at}" title="${c.name}: ${c.body}">${letter(c.name)}</i>`) : ""}
    ${v.duration ? (v.marks ?? []).map((m) => html`<u style="left:${(m.at / v.duration) * 100}%"></u>`) : ""}<span class="loop" hidden></span></div>`;
}
// Abschnitte (Intro, Hook …) als Knöpfe: Tippen springt hin
export const sections = (song, v) => v.marks?.length ? html`<div class="chips marks" role="group" aria-label="Abschnitte">${v.marks.map((m) => html`<button data-act="mark" data-song="${song.id}" data-v="${v.id}" data-at="${m.at}"><span class="num">${time(m.at)}</span> ${m.label}</button>`)}</div>` : "";
// A-B-Schleife und Tempo
const RATE = (r) => String(r).replace(".", ",") + "×";
function tools() {
  const l = P.getLoop(), a = abStart();
  return html`<div class="tools ${l || a !== null || P.settings.rate !== 1 ? "on" : ""}"><button class="btn btn-ghost ${l || a !== null ? "lit" : ""}" data-act="ab" aria-pressed="${!!l}">${l ? `Schleife ${time(l.a)}–${time(l.b)} aus` : a !== null ? `B setzen (ab ${time(a)})` : "A-B-Schleife"}</button>
    <button class="btn btn-ghost ${P.settings.rate !== 1 ? "lit" : ""}" data-act="rate" aria-label="Tempo ${RATE(P.settings.rate)}" title="Tempo">Tempo ${RATE(P.settings.rate)}</button></div>`;
}
let abA = null, abSong = null;
export const abStart = () => abSong === P.now()?.song.id ? abA : null;
export function abTap() {
  if (P.getLoop()) { P.setLoop(); abA = null; return "Schleife aus."; }
  const pos = P.position();
  if (abStart() === null) { abA = pos; abSong = P.now()?.song.id; drawPlayer(); return `A bei ${time(pos)}. Tippe noch einmal für das Ende.`; }
  const a = abA; abA = null;
  if (pos <= a + 0.5) { drawPlayer(); return "Das Ende muss nach dem Anfang liegen."; }
  P.setLoop(a, pos); return `Schleife von ${time(a)} bis ${time(pos)}.`;
}
export const rateText = () => "Tempo " + RATE(P.settings.rate);
export const nextRate = () => { const l = P.rates; P.setRate(l[(l.indexOf(P.settings.rate) + 1) % l.length]); return "Tempo " + RATE(P.settings.rate); };

// Songtext: mit Zeitangaben ([0:12.50] Zeile, wie LRC) läuft er mit dem Song mit
const STAMP = /^\[(\d{1,3}):(\d{1,2}(?:[.,]\d{1,3})?)\]\s?(.*)$/;
export function parseLyrics(t = "") {
  const rows = t.split(/\r?\n/), lines = [];
  let synced = 0;
  for (const r of rows) { const m = r.match(STAMP); if (m) { synced++; lines.push({ at: +m[1] * 60 + parseFloat(m[2].replace(",", ".")), text: m[3] }); } else if (r.trim()) lines.push({ at: null, text: r }); }
  return { synced: synced > 0 && synced >= lines.length / 2, lines };
}
export const plainLyrics = (t = "") => t.split(/\r?\n/).map((r) => r.replace(STAMP, "$3")).join("\n");
export function lyrics(song, v) {
  const p = parseLyrics(song.lyrics);
  if (!p.synced) return html`<p class="lyrics">${plainLyrics(song.lyrics)}</p>`;
  return html`<div class="lyrics synced" data-song="${song.id}" data-v="${v.id}">${p.lines.map((l) => l.at === null ? html`<p>${l.text}</p>` : html`<p><button data-act="mark" data-song="${song.id}" data-v="${v.id}" data-at="${l.at}">${l.text || "♪"}</button></p>`)}</div>`;
}
const stamp = (s) => { const m = Math.floor(s / 60), r = s - m * 60; return `[${String(m).padStart(2, "0")}:${r.toFixed(2).padStart(5, "0")}]`; };
export const toLrc = (lines, times) => lines.map((l, i) => (times[i] == null ? "" : stamp(times[i]) + " ") + l).join("\n");
export const hasStamps = (t = "") => parseLyrics(t).lines.some((l) => l.at !== null);
// Neuer Text, alte Zeiten: gleiche Zeilen behalten ihre Zeit (der Reihe nach gesucht), neue Zeilen haben noch keine
export function retime(old = "", text = "") {
  if (hasStamps(text) || !hasStamps(old)) return text;
  const prev = parseLyrics(old).lines, lines = text.split(/\r?\n/).filter((l) => l.trim()), times = [];
  let k = 0;
  for (const l of lines) { const j = prev.findIndex((p, i) => i >= k && p.text.trim() === l.trim()); if (j >= 0) { times.push(prev[j].at); k = j + 1; } else times.push(null); }
  return toLrc(lines, times);
}

// Tonart und Tempo, wenn bekannt
export const sound = (v) => [v.tone, v.bpm ? Math.round(v.bpm) + " BPM" : ""].filter(Boolean).join(" · ");
const REPEAT = { off: "Wiederholen aus", all: "Alle wiederholen", one: "Diesen Song wiederholen" };

// Ein Kommentar. mine = eigener Song: dann mit Lob oder Aufgabe, Haken und Löschen.
export function comment(c, { mine, jump, extra = "", del = true }) {
  const praise = isPraise(c), kind = c.done ? "Erledigt" : praise ? "Lob" : "Aufgabe";
  return html`<li class="${c.done ? "done" : praise ? "praise" : ""}"><span class="face-dot" style="--c:${hue(c.name)}" aria-hidden="true">${letter(c.name)}</span>
    <div><p class="by"><b class="cut">${c.name}</b><button class="at num" ${jump} data-at="${c.at}" aria-label="Zu ${time(c.at)} springen">${time(c.at)}</button>${extra}</p><p class="body">${c.body}</p>
      ${mine ? c.done ? html`<span class="tag">${kind}</span>` : html`<button class="tag ${praise ? "" : "todo"}" data-act="praise" data-id="${c.id}" data-on="${praise ? "" : 1}" aria-label="${kind}. ${praise ? "Zu Aufgabe machen" : "Zu Lob machen"}" title="${praise ? "Zu Aufgabe machen" : "Zu Lob machen"}">${kind}</button>` : ""}</div>
    ${mine ? html`<span class="do">${praise && !c.done ? "" : html`<button class="icon task ${c.done ? "on" : ""}" data-act="task" data-id="${c.id}" aria-pressed="${!!c.done}" aria-label="${c.done ? "Wieder offen" : "Als erledigt abhaken"}" title="${c.done ? "Wieder offen" : "Abhaken"}">${icon("check")}</button>`}${del ? html`<button class="icon" data-act="comment-del" data-id="${c.id}" aria-label="Kommentar löschen" title="Löschen">${icon("x")}</button>` : ""}</span>` : ""}</li>`;
}
export function comments(song, v, canDelete) {
  const list = song.comments.filter((c) => c.version === v.id);
  return html`<div class="talk" data-song="${song.id}" data-version="${v.id}">
    ${list.length ? html`<ul class="comments">${list.map((c) => comment(c, { mine: canDelete, jump: html`data-act="at"` }))}</ul>` : song.team ? html`<p class="muted">Noch keine Kommentare.</p>` : ""}
    ${song.team ? "" : html`<form class="say">${canDelete ? "" : html`<input name="name" placeholder="Dein Name" aria-label="Dein Name" maxlength="40" required value="${store.get("name", "")}">`}
      <input name="body" placeholder="Kommentar bei 0:00" aria-label="Kommentar" maxlength="500" required autocomplete="off"><button class="btn btn-ghost">Senden</button></form>`}
    ${canDelete ? html`<p class="small muted hint">Kommentare sehen auch alle, mit denen du den Song teilst. Falsch einsortiert? Tippe auf „Aufgabe“ oder „Lob“.</p>` : ""}</div>`;
}

// Party: Knopf mit Leuten. Läuft gerade keine, startet er eine.
const partyOn = () => P.party(), crowd = (p) => p.n > 1 ? `${p.n} Leute` : "Leute einladen";
const partyIcon = (cls = "") => { const p = partyOn(); return html`<button class="icon ${cls} ${p ? "lit" : ""}" data-act="party" aria-label="${p ? "Party, " + crowd(p) : "Party starten"}" title="${p ? "Party, " + crowd(p) : "Party starten"}">${icon("people")}</button>`; };

// ---------- Player-Anzeigen ----------
const mini = $("#mini"), big = $("#player");
let want = null, paneOn = false, miniKey = ""; // want = selbst gewählter Reiter, paneOn = am Handy ist der Bereich darunter aufgeklappt
const narrow = matchMedia("(max-width: 899px)");
narrow.addEventListener("change", () => big.open && drawBig());

// Lautstärke: ein Regler in der Leiste und einer im großen Player, beide zeigen dasselbe
let loud = 1;
export function mute() { const v = P.volume(); if (v > 0) { loud = v; P.volume(0); } else P.volume(loud); showVol(); }
function showVol() {
  const v = P.volume();
  for (const i of $$(".vol")) { if (+i.value !== v) i.value = v; i.style.setProperty("--v", v * 100 + "%"); }
  for (const b of $$('[data-act="mute"]')) { const t = v ? "Ton aus" : "Ton an"; if (b.title !== t) { b.innerHTML = icon(v ? "sound" : "mute"); b.title = t; b.setAttribute("aria-label", t); } }
}
const volBox = () => P.canMix ? html`<span class="vol-box"><button class="icon" data-act="mute"></button><input class="vol" type="range" min="0" max="1" step="0.01" aria-label="Lautstärke"></span>` : "";

export function drawPlayer() {
  const t = P.now(), playing = P.state.playing;
  if (pebble.song && !playing && !partyOn()) return drawPebble();
  clearInterval(pebbleTick); pebbleTick = 0;
  const pt = partyOn();
  if (mini.hidden && (t || pt)) motion.rise(mini, 60);
  mini.hidden = !t && !pt;
  if (!t) { miniKey = ""; document.body.classList.remove("playing"); for (const r of $$(".row.now")) r.classList.remove("now"); if (big.open) big.close();
    if (pt) mini.innerHTML = html`<button class="what" data-act="party"><span class="cover party-tile">${icon("people")}</span><span style="min-width:0"><b class="cut">${pt.label}</b><span class="sub cut">Tippe einen Song an, dann läuft er bei allen</span></span></button>${partyIcon()}`;
    return; }
  const { song, version: v } = t, key = [song.id, v.id, song.title, song.artist, song.coverUrl?.split("?")[0], v.peaks.length, pt && pt.label + pt.n].join();
  if (key !== miniKey) {
    miniKey = key;
    mini.innerHTML = html`<button class="what" data-act="big" aria-label="Player öffnen">${cover(song, true)}<span style="min-width:0"><b class="cut">${song.title}</b><span class="sub cut">${pt ? html`<span class="party-on">${pt.label}${pt.n > 1 ? `, ${pt.n} Leute` : ""}</span>` : song.artist || v.label}</span></span></button>
      <button class="icon only-wide" data-act="prev" aria-label="Zurück">${icon("prev")}</button><button class="icon" data-act="toggle"></button><button class="icon" data-act="next" aria-label="Weiter">${icon("next")}</button>
      <div class="mid num"><span class="t-now"></span>${wave(song, v, false)}<span>${time(v.duration)}</span>${P.canMix ? html`<input class="vol" type="range" min="0" max="1" step="0.01" aria-label="Lautstärke">` : ""}</div>${partyIcon(pt ? "" : "only-wide")}<span class="run"></span>`;
  }
  if (miniSong !== song.id) { if (miniSong) motion.rise($(".what", mini), 8); miniSong = song.id; }
  if (big.open) drawBig();
  for (const b of $$('[data-act="toggle"]')) { const was = b.getAttribute("aria-label"), t = playing ? "Pause" : "Abspielen"; if (was === t && b.firstElementChild) continue; b.innerHTML = icon(playing ? "pause" : "play"); b.setAttribute("aria-label", t); if (was) motion.pop(b.firstElementChild); }
  showVol();
  document.body.classList.toggle("playing", playing);
  for (const r of $$(".row[data-song]")) r.classList.toggle("now", r.dataset.song === song.id);
  tick();
}

// Pebble spielt gerade einen iTape-Song: dieselbe Leiste, die Knöpfe steuern dann Pebble
let pebbleTick = 0;
function drawPebble() {
  const s = pebble.song, own = lookupSong(s.id), key = "pebble" + [s.id, s.title, s.artist, !!own].join();
  mini.hidden = false;
  if (key !== miniKey) {
    miniKey = key;
    const inner = html`<span class="cover"><img src="${own ? picture(own) : s.cover || art.url(art.of(s.id))}" alt=""></span><span style="min-width:0"><b class="cut">${s.title}</b><span class="sub cut">Läuft über Pebble${s.artist ? " · " + s.artist : ""}</span></span>`;
    mini.innerHTML = html`${own ? html`<a class="what" href="#/song/${s.id}">${inner}</a>` : html`<div class="what">${inner}</div>`}
      <button class="icon" data-act="pebble-toggle"></button><button class="icon" data-act="pebble-next" aria-label="Weiter mit Spotify" title="Weiter mit Spotify">${icon("next")}</button><span class="run on"></span>`;
  }
  const b = $('[data-act="pebble-toggle"]', mini); b.innerHTML = icon(s.playing ? "pause" : "play"); b.setAttribute("aria-label", s.playing ? "Pause" : "Abspielen");
  for (const r of $$(".row[data-song]")) r.classList.toggle("now", r.dataset.song === s.id);
  const run = () => { if (pebble.song && miniKey.startsWith("pebble")) mini.style.setProperty("--p", (pebble.song.dur ? (pebble.position() / pebble.song.dur) * 100 : 0) + "%"); };
  run(); pebbleTick ||= setInterval(run, 500);
}
let lookupSong = () => null;
export const setPebbleLookup = (fn) => { lookupSong = fn; };

// Das Cover wächst beim Öffnen aus der kleinen Leiste nach vorn und beim Schließen wieder zurück.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function morph(from, change, to) {
  if (!document.startViewTransition || calm.matches || document.hidden) return change();
  const tag = (el, n) => { if (el) el.style.viewTransitionName = n; };
  tag(from(), "art"); big.classList.add("morph");
  const t = document.startViewTransition(() => { tag(from(), ""); change(); tag(to(), "art"); });
  moving = t;
  t.ready.catch(() => {}); t.finished.catch(() => {}).finally(() => { tag(to(), ""); big.classList.remove("morph"); setTimeout(() => { if (moving === t) moving = null; }, 400); });
}
// Der Browser verschluckt Klicks, solange das Cover wächst. Deshalb: Bewegung schon beim Berühren beenden und den Klick nachholen.
let moving = null;
addEventListener("pointerdown", () => moving?.skipTransition(), true);
addEventListener("click", (e) => {
  if (!moving || !e.isTrusted || e.target !== document.documentElement) return;
  moving.finished.catch(() => {}).finally(() => requestAnimationFrame(() => document.elementFromPoint(e.clientX, e.clientY)?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }))));
}, true);
const small = () => $(".cover", mini), large = () => $(".big .cover", big);
export function openBig() {
  if (big.open || !P.now()) return;
  want = null; paneOn = false;
  morph(small, () => { if (!big.open) big.showModal(); big.scrollTop = 0; drawPlayer(); }, large);
}
export const closeBig = () => { if (big.open) morph(large, () => big.close(), small); };
const closePane = () => morph(large, () => { paneOn = false; drawBig(); }, large);
big.addEventListener("cancel", (e) => { e.preventDefault(); if (paneOn && narrow.matches) closePane(); else closeBig(); }); // Escape oder Zurück-Geste
export function setTab(t) {
  const q = () => $$(".rest .seg button", big), a = q(), i = a.findIndex((b) => b.matches("[aria-selected=true]")), was = a[i]?.getBoundingClientRect();
  // Am Handy klappt der Bereich auf und das Cover wird klein. Noch einmal tippen klappt ihn wieder zu.
  if (narrow.matches) {
    if (paneOn && a[i]?.dataset.tab === t) return closePane();
    if (!paneOn) return morph(large, () => { want = t; paneOn = true; drawPlayer(); }, large);
  }
  want = t; drawPlayer();
  const l = q(), j = l.findIndex((b) => b.matches("[aria-selected=true]"));
  if (i !== j) { if (!narrow.matches) motion.glide(l[j], was, "::after"); motion.pane($(".rest .seg + div", big), Math.sign(j - i)); }
}
let curveTab = null; // Reiter „Hörkurve“ für eigene Songs, kommt aus der App
export const setCurveTab = (fn) => { curveTab = fn; };
let heartOf = () => null; // Herz: eigener Lieblingssong oder „Gefällt mir“, kommt aus der App
export const setHeart = (fn) => { heartOf = fn; };

// Ruhiger Hintergrund in der Farbe des Covers. Nur ein dunkler (im hellen Design: heller) Ton, damit alles lesbar bleibt.
const tones = new Map();
async function toneOf(url) {
  const img = new Image(); img.crossOrigin = "anonymous"; img.src = url; await img.decode();
  const c = document.createElement("canvas"); c.width = c.height = 24; const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 24, 24);
  const d = g.getImageData(0, 0, 24, 24).data; let x = 0, y = 0, sum = 0, all = 0;
  for (let i = 0; i < d.length; i += 4) {
    const [r, n, b] = [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255], hi = Math.max(r, n, b), lo = Math.min(r, n, b), k = hi - lo;
    if (k > 0) { const h = ((hi === r ? (n - b) / k : hi === n ? 2 + (b - r) / k : 4 + (r - n) / k) * Math.PI) / 3; x += Math.cos(h) * k; y += Math.sin(h) * k; } // kräftige Farben zählen mehr
    sum += k; all++;
  }
  return { h: Math.round((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, s: Math.round(Math.min(34, (sum / all) * 110)) };
}
function paint(song) {
  const url = picture(song), k = url.split("?")[0];
  if (big.dataset.tone === k) return;
  big.dataset.tone = k;
  const set = (t) => { if (big.dataset.tone !== k) return; big.classList.toggle("toned", !!t); if (t) { big.style.setProperty("--h", t.h); big.style.setProperty("--s", t.s + "%"); } };
  if (!tones.has(k)) tones.set(k, toneOf(url).catch(() => { tones.delete(k); return null; }));
  tones.get(k).then(set);
}

let miniSong = "", bigSong = "", lines = null; // lines = mitlaufende Zeilen des laufenden Songs
// Nur ersetzen, was sich geändert hat: So bleiben Rollstand, Eingaben und Bewegungen erhalten.
function put(sel, h) {
  const el = $(sel, big), s = String(h);
  if (el._h === s) return false;
  const act = el.contains(document.activeElement) ? document.activeElement.dataset.act : "";
  el._h = s; el.innerHTML = s;
  if (act) { const l = $$(`[data-act="${act}"]`, el); if (l.length === 1) l[0].focus({ preventScroll: true }); }
  return true;
}
function queueHtml(q, up, pt) {
  if (!up.length) return html`<p class="muted">${pt ? "Danach kommt nichts mehr. Über „Mehr“ bei einem Song fügt ihr etwas hinzu." : "Danach kommt nichts mehr."}</p>`;
  return html`<ul class="rows">${up.map((i, n) => { const r = P.resolve(i), k = P.state.index + 1 + n; return r && html`<li class="row"><button class="open" data-act="jump" data-i="${k}">${cover(r.song)}<span style="min-width:0"><b class="cut">${r.song.title}</b><span class="sub cut">${[r.song.artist, i.by && !i.bg ? "von " + i.by : ""].filter(Boolean).join(" · ")}</span></span></button>
    ${pt && !pt.can(i) ? "" : html`<button class="icon" data-act="unqueue" data-i="${k}" aria-label="${r.song.title} aus der Warteschlange nehmen">${icon("x")}</button>`}</li>`; })}</ul>`;
}
function textHtml(song, v, mine) {
  const btn = (act, t) => html`<button class="btn btn-ghost" data-act="${act}" data-id="${song.id}">${t}</button>`;
  if (!song.lyrics) return html`<p class="muted">Noch kein Songtext. Er kann beim Abspielen Zeile für Zeile mitlaufen.</p><p style="margin-top:14px">${btn("lyr-add", "Songtext hinzufügen")}</p>`;
  if (lines) return html`<div class="karaoke on">${lyrics(song, v)}${mine ? html`<button class="kara-edit" data-act="lyr-edit" data-id="${song.id}">Songtext bearbeiten</button>` : ""}</div>`;
  return html`<div class="karaoke">${lyrics(song, v)}${mine ? html`<p class="row-btns">${hasStamps(song.lyrics) ? btn("lyr-edit", "Weiter synchronisieren") : html`${btn("lyr-sync", "Mit dem Song synchronisieren")}${btn("lyr-edit", "Songtext bearbeiten")}`}</p>` : ""}</div>`;
}
function drawBig() {
  const pt = partyOn(), { song, version: v } = P.now(), q = P.state.queue, up = q.slice(P.state.index + 1), mine = !song.link && !song.team;
  paint(song);
  if (!$(".in", big)) big.innerHTML = html`<div class="in"><div class="bar-top"><button class="icon" data-act="small" aria-label="Player schließen">${icon("close")}</button><div class="from"></div><div class="bar-acts"></div></div>
    <div class="left"><div class="art-box"></div><div class="names"></div><div class="vers-box"></div><button class="now-line cut" data-act="tab" data-tab="text" aria-label="Songtext öffnen"></button></div>
    <div class="dock"><div class="sects"></div><div class="wave-box"></div><div class="times num"><span class="t-now"></span><p class="live-say" aria-live="polite"></p><span class="t-len"></span></div><div class="deck"><div class="tool-box"></div><div class="ctrl-box"></div><div class="vol-side">${volBox()}</div></div></div>
    <div class="rest"><div class="seg" role="tablist" aria-label="Zum Song"></div><div class="pane-body" role="tabpanel"></div></div></div>`;
  // Kopf: woher der Song kommt, in der Party steht dort die Party
  const z = P.sleeping(), stops = z === "end" ? "Stoppt nach diesem Song" : z ? `Stoppt in ${z} Min.` : "", place = q.length > 1 ? `${P.state.index + 1} von ${q.length}` : "";
  put(".from", pt ? html`<button class="party-pill" data-act="party">${icon("people")}<span class="cut">${pt.label}, ${crowd(pt)}</span></button>`
    : html`<p class="cut">${stops || [P.state.from && `Aus „${P.state.from}“`, place].filter(Boolean).join(", ")}</p>`);
  put(".bar-acts", html`${pt ? "" : html`${partyIcon("party-btn wide-only")}<button class="icon ${z ? "on" : "wide-only"}" data-act="timer" aria-label="${stops || "Schlaf-Timer"}" title="${stops || "Schlaf-Timer"}">${icon("moon")}</button>`}${mine ? html`<button class="icon wide-only" data-act="share" data-kind="song" data-id="${song.id}" aria-label="Song senden" title="Senden">${icon("share")}</button>` : ""}<button class="icon" data-act="big-menu" data-id="${song.id}" aria-label="Mehr" title="Mehr">${icon("more")}</button>`);
  // Das Cover bleibt stehen, solange derselbe Song läuft. So laufen die Animationen ohne Sprung weiter.
  const art = song.id + !!song.link + !!pt + (song.coverUrl?.split("?")[0] ?? "");
  if (big.dataset.art !== art) {
    $(".art-box", big).innerHTML = html`<div class="big ${big.dataset.art && !big.classList.contains("morph") ? "swap" : ""}"><span class="disc" aria-hidden="true"></span>${cover(song, true)}</div>`;
    big.dataset.art = art;
  }
  const h = heartOf(song), liked = $('.names [aria-pressed="false"][data-id]', big)?.dataset.id;
  const fresh = put(".names", html`<div class="song-name"><p class="title">${song.title}</p><p class="muted cut">${[song.artist, song.versions.length > 1 || v.label !== "Version 1" ? v.label : "", sound(v)].filter(Boolean).join(" · ")}</p></div>
    ${song.team || song.clip || song.vote ? "" : html`<button class="icon" data-act="to-list" data-id="${song.id}" aria-label="Zu Playlist hinzufügen" title="Zu Playlist hinzufügen">${icon("tolist")}</button>`}${h ? html`<button class="icon heart ${h.on ? "on" : ""}" data-act="${h.act}" data-id="${song.id}" aria-pressed="${!!h.on}" aria-label="${h.label}" title="${h.label}">${icon("heart")}</button>` : ""}<button class="icon play" data-act="toggle"></button>`);
  if (fresh && h?.on && liked === song.id) motion.pop($(".names .heart svg", big));
  const vers = pt || !mine || song.versions.length < 2 ? [] : [...song.versions].reverse();
  if (put(".vers-box", vers.length ? html`<div class="chips vers" role="group" aria-label="Version vergleichen">${vers.map((x) => html`<button data-act="ver" data-v="${x.id}" aria-pressed="${x.id === v.id}">${x.label}</button>`)}</div>` : "")) { const c = $(".vers [aria-pressed=true]", big), box = c?.parentElement; if (box) box.scrollLeft = c.offsetLeft - box.clientWidth / 2 + c.offsetWidth / 2; }
  // Abschnitte stehen über der Welle, jeder an seiner Stelle und so breit wie bis zum nächsten
  const m = v.duration ? v.marks ?? [] : [], pc = (s) => (Math.min(s, v.duration) / v.duration) * 100;
  put(".sects", m.length ? html`<div class="chips marks" role="group" aria-label="Abschnitte">${m.map((x, i) => html`<button data-act="mark" data-song="${song.id}" data-v="${v.id}" data-at="${x.at}" title="${x.label}, ${time(x.at)}" style="left:${pc(x.at)}%;width:${pc(m[i + 1]?.at ?? v.duration) - pc(x.at)}%">${x.label}</button>`)}</div>` : "");
  put(".wave-box", wave(song, v)); put(".t-len", time(v.duration));
  const r = P.state.repeat, mix = P.state.shuffle && !pt, mixText = pt ? "Warteschlange mischen" : "Zufällig";
  put(".tool-box", pt ? "" : tools());
  put(".ctrl-box", html`<div class="controls"><button class="icon mode ${mix ? "lit" : ""}" data-act="mode-shuffle" aria-pressed="${mix}" aria-label="${mixText}" title="${mixText}">${icon("shuffle")}</button><button class="icon" data-act="prev" aria-label="Zurück">${icon("prev")}</button><button class="icon play" data-act="toggle"></button><button class="icon" data-act="next" aria-label="Weiter">${icon("next")}</button>${pt ? html`<span class="icon mode"></span>` : html`<button class="icon mode ${r !== "off" ? "lit" : ""}" data-act="mode-repeat" aria-label="${REPEAT[r]}" title="${REPEAT[r]}">${icon(r === "one" ? "repeat1" : "repeat")}</button>`}</div>`);
  // Reiter: am PC rechts neben dem Cover, am Handy unten als Knöpfe
  const p = parseLyrics(song.lyrics); lines = p.synced ? p.lines.filter((l) => l.at !== null) : null;
  $(".now-line", big).hidden = !lines;
  const talk = song.comments.filter((c) => c.version === v.id).length, tabs = [(song.lyrics || (mine && !document.body.classList.contains("guest"))) && ["text", "Songtext", "list"], !v.id.startsWith("party-") && !song.vote && ["talk", "Kommentare", "say", talk], ["queue", "Als Nächstes", "tolist"], mine && curveTab && ["curve", "Hörkurve", "wave"]].filter(Boolean);
  const tab = tabs.some(([k]) => k === want) ? want : song.lyrics ? "text" : "queue", open = paneOn || !narrow.matches;
  big.classList.toggle("pane-on", paneOn);
  put(".rest .seg", html`${tabs.map(([k, t, ic, n]) => html`<button role="tab" data-act="tab" data-tab="${k}" aria-selected="${open && k === tab}">${icon(ic)}<span>${t}${n ? html` <span class="num">${n}</span>` : ""}</span></button>`)}`);
  // Wer gerade einen Kommentar schreibt, wird nicht unterbrochen
  const a = document.activeElement;
  if (!(big.contains(a) && a.matches(".say input") && a.value && tab === "talk")) put(".pane-body", tab === "curve" ? curveTab(song, v) : tab === "text" ? textHtml(song, v, mine) : tab === "talk" ? comments(song, v, mine) : queueHtml(q, up, pt));
  if (bigSong !== song.id) { if (bigSong && !big.classList.contains("morph")) motion.rise($(".song-name", big)); bigSong = song.id; $(".pane-body", big).scrollTop = 0; }
}

// Läuft mehrmals pro Sekunde: nur Fortschritt anzeigen, nichts neu aufbauen
export function tick() {
  const t = P.now(), pos = P.position(), dur = P.duration(), pc = dur ? Math.min(100, (pos / dur) * 100) : 0;
  for (const w of $$(".wave")) {
    const on = t && w.dataset.version === t.version.id;
    if (w.dataset.drag) continue;
    w.style.setProperty("--p", on ? pc + "%" : "0%");
    w.setAttribute("aria-valuenow", on ? Math.round(pos) : 0); w.setAttribute("aria-valuetext", time(on ? pos : 0));
    const lp = $(".loop", w), l = on && P.getLoop(), len = +w.dataset.len || dur;
    if (lp) { lp.hidden = !l; if (l && len) { lp.style.left = (l.a / len) * 100 + "%"; lp.style.width = ((l.b - l.a) / len) * 100 + "%"; } }
  }
  for (const e of $$(".t-now")) e.textContent = time(pos);
  // Mitlaufender Songtext: aktuelle Zeile hervorheben, im Player mitscrollen
  for (const box of $$(".lyrics.synced")) {
    const ls = $$("button", box), on = t && box.dataset.v === t.version.id;
    let cur = -1;
    if (on) ls.forEach((b, i) => { if (+b.dataset.at <= pos + 0.15) cur = i; });
    ls.forEach((b, i) => b.classList.toggle("on", i === cur));
    // Nur die Anzeige unter dem Cover rollt mit, die Seite selbst bleibt stehen
    if (on && cur >= 0 && box.dataset.cur !== String(cur) && box.clientHeight) { const first = !box.dataset.cur; box.dataset.cur = cur; if (box.closest(".karaoke")) box.scrollTo({ top: ls[cur].offsetTop - box.clientHeight / 2 + ls[cur].offsetHeight / 2, behavior: calm.matches || first ? "instant" : "smooth" }); }
  }
  if (big.open && t) {
    const l = $(".now-line", big), n = lines ? lines.findLastIndex((x) => x.at <= pos + 0.15) : -1, say = lines ? lines[Math.max(0, n)]?.text || "♪" : "";
    l.classList.toggle("soon", n < 0);
    if (l.textContent !== say) { l.textContent = say; if (say) motion.rise(l, 8); }
    const m = $$(".sects button", big), k = m.findLastIndex((b) => +b.dataset.at <= pos + 0.15);
    m.forEach((b, i) => b.classList.toggle("on", i === k));
  }
  if (!miniKey.startsWith("pebble")) mini.style.setProperty("--p", pc + "%");
  for (const f of $$(".talk")) { const i = $("[name=body]", f); if (i) i.placeholder = "Kommentar bei " + time(t?.version.id === f.dataset.version ? pos : 0); }
  // Kommentare erscheinen beim Abspielen an ihrer Stelle, jeweils ein paar Sekunden lang
  const live = $(".live-say", big);
  if (live && t) {
    const c = t.song.comments.filter((x) => x.version === t.version.id && pos >= x.at && pos < x.at + 5).pop(), say = c ? `${c.name}: ${c.body}` : "";
    if (live.textContent !== say) live.textContent = say;
  }
}

// Spulen auf der Wellenform: ziehen, tippen oder Pfeiltasten. Läuft der Song noch nicht, startet er dort.
export function seekWave(w, frac) {
  const at = frac * (+w.dataset.len || P.duration()), t = P.now();
  if (t?.version.id === w.dataset.version) P.seek(at); else P.play([{ song: w.dataset.song, version: w.dataset.version }], 0, at);
}
document.addEventListener("pointerdown", (e) => {
  const w = e.target.closest?.(".wave");
  if (!w || e.button) return;
  const r = w.getBoundingClientRect(), f = (x) => Math.max(0, Math.min(1, (x.clientX - r.left) / r.width));
  w.dataset.drag = 1; w.setPointerCapture(e.pointerId); w.style.setProperty("--p", f(e) * 100 + "%");
  const move = (x) => w.style.setProperty("--p", f(x) * 100 + "%");
  const end = (x) => { delete w.dataset.drag; w.removeEventListener("pointermove", move); w.removeEventListener("pointerup", end); w.removeEventListener("pointercancel", end); if (x.type !== "pointerup") return tick(); const c = Math.abs(x.clientX - e.clientX) < 6 && e.target.closest("i"); seekWave(w, c ? +c.dataset.at / (+w.dataset.len || 1) : f(x)); };
  w.addEventListener("pointermove", move); w.addEventListener("pointerup", end); w.addEventListener("pointercancel", end);
});
document.addEventListener("keydown", (e) => {
  const w = e.target.closest?.(".wave"), step = { ArrowRight: 5, ArrowLeft: -5 }[e.key];
  if (w && step && P.now()?.version.id === w.dataset.version) { e.preventDefault(); P.seek(Math.max(0, P.position() + step)); }
});
document.addEventListener("input", (e) => { if (e.target.matches?.(".vol")) { P.volume(+e.target.value); showVol(); } });
