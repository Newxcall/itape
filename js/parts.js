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

export function wave(song, v, marks = true) {
  const p = v.peaks.length ? v.peaks : Array(140).fill(12), d = bars(p), box = `0 0 ${p.length * 3 - 1} 100`;
  const svg = (c) => html`<svg class="${c}" viewBox="${box}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  return html`<div class="wave" data-song="${song.id}" data-version="${v.id}" data-len="${v.duration}" role="slider" tabindex="0" aria-label="Stelle im Song" aria-valuemin="0" aria-valuemax="${Math.round(v.duration)}" aria-valuenow="0">
    ${svg("")}${svg("done")}${marks && v.duration ? song.comments.filter((c) => c.version === v.id).map((c) => html`<i style="left:${(c.at / v.duration) * 100}%"></i>`) : ""}
    ${v.duration ? (v.marks ?? []).map((m) => html`<u style="left:${(m.at / v.duration) * 100}%"></u>`) : ""}<span class="loop" hidden></span></div>`;
}
// Abschnitte (Intro, Hook …) als Knöpfe: Tippen springt hin
export const sections = (song, v) => v.marks?.length ? html`<div class="chips marks" role="group" aria-label="Abschnitte">${v.marks.map((m) => html`<button data-act="mark" data-song="${song.id}" data-v="${v.id}" data-at="${m.at}"><span class="num">${time(m.at)}</span> ${m.label}</button>`)}</div>` : "";
// A-B-Schleife und Tempo
const RATE = (r) => String(r).replace(".", ",") + "×";
function tools() {
  const l = P.getLoop(), a = abStart();
  return html`<div class="tools"><button class="btn btn-ghost ${l || a !== null ? "lit" : ""}" data-act="ab" aria-pressed="${!!l}">${l ? `Schleife ${time(l.a)}–${time(l.b)} aus` : a !== null ? `B setzen (ab ${time(a)})` : "A-B-Schleife"}</button>
    <button class="btn btn-ghost ${P.settings.rate !== 1 ? "lit" : ""}" data-act="rate" aria-label="Tempo ${RATE(P.settings.rate)}" title="Tempo">Tempo ${RATE(P.settings.rate)}</button></div>`;
}
let abA = null, abSong = null;
const abStart = () => abSong === P.now()?.song.id ? abA : null;
export function abTap() {
  if (P.getLoop()) { P.setLoop(); abA = null; return "Schleife aus."; }
  const pos = P.position();
  if (abStart() === null) { abA = pos; abSong = P.now()?.song.id; drawPlayer(); return `A bei ${time(pos)}. Tippe noch einmal für das Ende.`; }
  const a = abA; abA = null;
  if (pos <= a + 0.5) { drawPlayer(); return "Das Ende muss nach dem Anfang liegen."; }
  P.setLoop(a, pos); return `Schleife von ${time(a)} bis ${time(pos)}.`;
}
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

export function comments(song, v, canDelete) {
  const list = song.comments.filter((c) => c.version === v.id);
  return html`<div class="talk" data-song="${song.id}" data-version="${v.id}">
    ${list.length ? html`<ul class="comments">${list.map((c) => html`<li class="${c.done ? "done" : ""}"><button class="at num" data-act="at" data-at="${c.at}" aria-label="Zu ${time(c.at)} springen">${time(c.at)}</button><p><b>${c.name}</b> ${c.body}</p>
      ${canDelete ? html`<button class="icon task ${c.done ? "on" : ""}" data-act="task" data-id="${c.id}" aria-pressed="${!!c.done}" aria-label="${c.done ? "Wieder offen" : "Als erledigt abhaken"}" title="${c.done ? "Erledigt" : "Abhaken"}">${icon("check")}</button><button class="icon" data-act="comment-del" data-id="${c.id}" aria-label="Kommentar löschen">${icon("x")}</button>` : ""}</li>`)}</ul>` : ""}
    ${song.team ? "" : html`<form class="say">${canDelete ? "" : html`<input name="name" placeholder="Dein Name" aria-label="Dein Name" maxlength="40" required value="${store.get("name", "")}">`}
      <input name="body" placeholder="Kommentar bei 0:00" aria-label="Kommentar" maxlength="500" required autocomplete="off"><button class="btn btn-ghost">Senden</button></form>`}
    ${canDelete ? html`<p class="small muted" style="margin-top:8px">Kommentare sehen auch alle, mit denen du den Song teilst. Mit dem Haken machst du sie zur erledigten Aufgabe.</p>` : ""}</div>`;
}

// Party: Knopf mit Leuten. Läuft gerade keine, startet er eine.
const partyOn = () => P.party(), crowd = (p) => p.n > 1 ? `${p.n} Leute` : "Leute einladen";
const partyIcon = (cls = "") => { const p = partyOn(); return html`<button class="icon ${cls} ${p ? "lit" : ""}" data-act="party" aria-label="${p ? "Party, " + crowd(p) : "Party starten"}" title="${p ? "Party, " + crowd(p) : "Party starten"}">${icon("people")}</button>`; };

// ---------- Player-Anzeigen ----------
const mini = $("#mini"), big = $("#player");
let tab = "queue", miniKey = "";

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
      <div class="mid num"><span class="t-now"></span>${wave(song, v, false)}<span>${time(v.duration)}</span><input class="vol" type="range" min="0" max="1" step="0.01" value="${P.volume()}" aria-label="Lautstärke"></div>${partyIcon(pt ? "" : "only-wide")}<span class="run"></span>`;
  }
  if (miniSong !== song.id) { if (miniSong) motion.rise($(".what", mini), 8); miniSong = song.id; }
  if (big.open) drawBig();
  for (const b of $$('[data-act="toggle"]')) { const was = b.getAttribute("aria-label"); b.innerHTML = icon(playing ? "pause" : "play"); if (was && was !== (playing ? "Pause" : "Abspielen")) motion.pop(b.firstElementChild); b.setAttribute("aria-label", playing ? "Pause" : "Abspielen"); }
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
  tab = "queue";
  morph(small, () => { if (!big.open) big.showModal(); big.scrollTop = 0; drawPlayer(); }, large);
}
export const closeBig = () => { if (big.open) morph(large, () => big.close(), small); };
big.addEventListener("cancel", (e) => { e.preventDefault(); closeBig(); }); // Escape oder Zurück-Geste
export function setTab(t) {
  const q = () => $$(".rest .seg button", big), a = q(), i = a.findIndex((b) => b.matches("[aria-selected=true]")), was = a[i]?.getBoundingClientRect();
  tab = t; drawPlayer();
  const l = q(), j = l.findIndex((b) => b.matches("[aria-selected=true]"));
  if (i !== j) { motion.glide(l[j], was, "::after"); motion.pane($(".rest .seg + div", big), Math.sign(j - i)); }
}
let curveTab = null; // Reiter „Hörkurve“ für eigene Songs, kommt aus der App
export const setCurveTab = (fn) => { curveTab = fn; };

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

let miniSong = "", bigSong = "";
function drawBig() {
  // Wer gerade einen Kommentar schreibt, wird nicht unterbrochen
  const a = document.activeElement;
  if (big.contains(a) && a.matches(".say input") && a.value) return;
  const pt = partyOn(), { song, version: v } = P.now(), q = P.state.queue, up = q.slice(P.state.index + 1);
  paint(song);
  // Das Cover bleibt stehen, solange derselbe Song läuft. So laufen die Animationen ohne Sprung weiter.
  const art = song.id + !!song.link + !!pt + (song.coverUrl?.split("?")[0] ?? "");
  if (big.dataset.art !== art || !$(".rest", big)) {
    big.innerHTML = html`<div class="in"><div class="bar-top"><button class="icon" data-act="small" aria-label="Player schließen">${icon("close")}</button>
      ${html`<div>${partyIcon("party-btn")}<button class="icon" data-act="timer" aria-label="Schlaf-Timer" title="Schlaf-Timer">${icon("moon")}</button>${song.team || song.clip || song.vote ? "" : html`<button class="icon" data-act="to-list" data-id="${song.id}" aria-label="Zu Playlist hinzufügen" title="Zu Playlist hinzufügen">${icon("tolist")}</button>`}${song.link || song.team ? "" : html`<button class="icon" data-act="share" data-kind="song" data-id="${song.id}" aria-label="Song senden">${icon("share")}</button>`}<button class="icon" data-act="menu" data-id="${song.id}" aria-label="Mehr">${icon("more")}</button></div>`}</div>
      <div class="left"><div class="big ${big.dataset.art && big.dataset.art !== art && !big.classList.contains("morph") ? "swap" : ""}"><span class="disc" aria-hidden="true"></span>${cover(song, true)}</div><div class="karaoke"></div></div><div class="rest"></div></div>`;
    big.dataset.art = art; big.dataset.kara = "";
  }
  // Unter dem Cover: Songtext Zeile für Zeile, passend zur Stelle im Song
  const kara = [song.id, v.id, song.lyrics ?? ""].join("|");
  if (big.dataset.kara !== kara) {
    big.dataset.kara = kara;
    const p = parseLyrics(song.lyrics), own = !song.link && !song.team;
    $(".karaoke", big).innerHTML = p.synced ? html`${lyrics(song, v)}${own ? html`<button class="kara-edit" data-act="lyr-edit" data-id="${song.id}">Songtext bearbeiten</button>` : ""}`
      : song.lyrics && own ? (hasStamps(song.lyrics)
        ? html`<p class="small muted">Der Songtext läuft erst bei einigen Zeilen mit.</p><button class="btn btn-ghost" data-act="lyr-edit" data-id="${song.id}">Weiter synchronisieren</button>`
        : html`<p class="small muted">Der Songtext läuft noch nicht mit.</p><button class="btn btn-ghost" data-act="lyr-sync" data-id="${song.id}">Jetzt synchronisieren</button>`) : "";
    $(".karaoke", big).classList.toggle("on", p.synced);
  }
  if (tab === "text" && !song.lyrics) tab = "queue";
  const ownSong = !song.link && !song.team && curveTab;
  if (tab === "curve" && !ownSong) tab = "queue";
  const r = P.state.repeat, vers = pt ? [] : song.versions.length > 1 && !song.link && !song.team ? [...song.versions].reverse() : [];
  $(".rest", big).innerHTML = html`<div><p class="title">${song.title}</p><p class="muted">${[song.artist, song.versions.length > 1 || v.label !== "Version 1" ? v.label : "", sound(v)].filter(Boolean).join(" · ")}</p>
      ${pt ? html`<button class="party-pill" data-act="party">${icon("people")}<span class="cut">${pt.label}, ${crowd(pt)}</span></button>` : ""}
      ${vers.length ? html`<div class="chips vers" role="group" aria-label="Version vergleichen">${vers.map((x) => html`<button data-act="ver" data-v="${x.id}" aria-pressed="${x.id === v.id}">${x.label}</button>`)}</div>` : ""}
      <div style="margin-top:18px">${wave(song, v)}<div class="times num"><span class="t-now"></span><span>${time(v.duration)}</span></div><p class="live-say small" aria-live="polite"></p>${sections(song, v)}</div>
      <div class="controls" style="margin-top:6px"><button class="icon mode ${P.state.shuffle && !pt ? "lit" : ""}" data-act="mode-shuffle" aria-pressed="${P.state.shuffle && !pt}" aria-label="${pt ? "Warteschlange mischen" : "Zufällig"}" title="${pt ? "Warteschlange mischen" : "Zufällig"}">${icon("shuffle")}</button><button class="icon" data-act="prev" aria-label="Zurück">${icon("prev")}</button><button class="icon play" data-act="toggle"></button><button class="icon" data-act="next" aria-label="Weiter">${icon("next")}</button>${pt ? html`<span class="icon mode"></span>` : html`<button class="icon mode ${r !== "off" ? "lit" : ""}" data-act="mode-repeat" aria-label="${REPEAT[r]}" title="${REPEAT[r]}">${icon(r === "one" ? "repeat1" : "repeat")}</button>`}</div>${pt ? "" : tools()}</div>
    <div><div class="seg" role="tablist"><button role="tab" data-act="tab" data-tab="queue" aria-selected="${tab === "queue"}">Als Nächstes</button>
        ${v.id.startsWith("party-") ? "" : html`<button role="tab" data-act="tab" data-tab="talk" aria-selected="${tab === "talk"}">Kommentare</button>`}${song.lyrics ? html`<button role="tab" data-act="tab" data-tab="text" aria-selected="${tab === "text"}">Songtext</button>` : ""}${ownSong ? html`<button role="tab" data-act="tab" data-tab="curve" aria-selected="${tab === "curve"}">Hörkurve</button>` : ""}</div>
      <div style="padding-top:12px">${tab === "curve" ? curveTab(song, v) : tab === "text" ? html`${lyrics(song, v)}${!song.link && !song.team ? html`<p style="margin-top:14px"><button class="btn btn-ghost" data-act="lyr-edit" data-id="${song.id}">Songtext bearbeiten</button></p>` : ""}` : tab === "talk" ? comments(song, v, !song.link && !song.team) : up.length
        ? html`<ul class="rows" style="border:0">${up.map((i, n) => { const r = P.resolve(i); return r && html`<li class="row"><button class="open" data-act="jump" data-i="${P.state.index + 1 + n}">${cover(r.song)}<span style="min-width:0"><b class="cut">${r.song.title}</b><span class="sub cut">${[r.song.artist, i.by && !i.bg ? "von " + i.by : ""].filter(Boolean).join(" · ")}</span></span></button>
            ${pt && !pt.can(i) ? "" : html`<button class="icon" data-act="unqueue" data-i="${P.state.index + 1 + n}" aria-label="${r.song.title} aus der Warteschlange nehmen">${icon("x")}</button>`}</li>`; })}</ul>`
        : html`<p class="muted">${pt ? "Danach kommt nichts mehr. Über „Mehr“ bei einem Song fügt ihr etwas hinzu." : "Danach kommt nichts mehr."}</p>`}</div></div>`;
  if (bigSong !== song.id) { if (bigSong && !big.classList.contains("morph")) { motion.rise($(".title", big)); motion.rise($(".title + p", big), 14); } bigSong = song.id; }
  const pb = $(".party-btn", big); if (pb) pb.hidden = !!pt; // in der Party steht sie schon unter dem Titel
  const tb = $('[data-act="timer"]', big), z = P.sleeping();
  if (tb) tb.hidden = !!pt;
  tb?.classList.toggle("on", !!z); tb?.setAttribute("title", z === "end" ? "Stoppt nach diesem Song" : z ? `Stoppt in ${z} Min.` : "Schlaf-Timer");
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
    if (on && cur >= 0 && box.dataset.cur !== String(cur)) { box.dataset.cur = cur; if (box.closest(".karaoke")) box.scrollTo({ top: ls[cur].offsetTop - box.clientHeight / 2 + ls[cur].offsetHeight / 2, behavior: calm.matches ? "instant" : "smooth" }); }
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
  const end = (x) => { delete w.dataset.drag; w.removeEventListener("pointermove", move); w.removeEventListener("pointerup", end); w.removeEventListener("pointercancel", end); if (x.type === "pointerup") seekWave(w, f(x)); else tick(); };
  w.addEventListener("pointermove", move); w.addEventListener("pointerup", end); w.addEventListener("pointercancel", end);
});
document.addEventListener("keydown", (e) => {
  const w = e.target.closest?.(".wave"), step = { ArrowRight: 5, ArrowLeft: -5 }[e.key];
  if (w && step && P.now()?.version.id === w.dataset.version) { e.preventDefault(); P.seek(Math.max(0, P.position() + step)); }
});
document.addEventListener("input", (e) => { if (e.target.matches?.(".vol")) P.volume(+e.target.value); });
