// Bausteine, die auf mehreren Seiten vorkommen: Cover, Wellenform, Kommentare, Mini-Player und großer Player.
import { full } from "./api.js";
import * as art from "./art.js";
import * as P from "./player.js";
import { $, $$, html, icon, time, store } from "./util.js";

const bars = (peaks, w = 2, gap = 1) => peaks.map((p, i) => `M${i * (w + gap)} ${50 - p / 2}h${w}v${p}h-${w}z`).join("");

// Ohne Bild bekommt jeder Song seinen eigenen Farbverlauf.
export const picture = (song) => song?.coverUrl ? full(song.coverUrl) : art.url(art.of(song?.id));
export const cover = (song, big = false) => html`<span class="cover"><img src="${picture(song)}" alt="" ${big ? "" : "loading=lazy"}></span>`;

export function wave(song, v, marks = true) {
  const p = v.peaks.length ? v.peaks : Array(140).fill(12), d = bars(p), box = `0 0 ${p.length * 3 - 1} 100`;
  const svg = (c) => html`<svg class="${c}" viewBox="${box}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}"/></svg>`;
  return html`<div class="wave" data-song="${song.id}" data-version="${v.id}" data-len="${v.duration}" role="slider" tabindex="0" aria-label="Stelle im Song" aria-valuemin="0" aria-valuemax="${Math.round(v.duration)}" aria-valuenow="0">
    ${svg("")}${svg("done")}${marks && v.duration ? song.comments.filter((c) => c.version === v.id).map((c) => html`<i style="left:${(c.at / v.duration) * 100}%"></i>`) : ""}</div>`;
}

// Tonart und Tempo, wenn bekannt
export const sound = (v) => [v.tone, v.bpm ? Math.round(v.bpm) + " BPM" : ""].filter(Boolean).join(" · ");
const REPEAT = { off: "Wiederholen aus", all: "Alle wiederholen", one: "Diesen Song wiederholen" };

export function comments(song, v, canDelete) {
  const list = song.comments.filter((c) => c.version === v.id);
  return html`<div class="talk" data-song="${song.id}" data-version="${v.id}">
    ${list.length ? html`<ul class="comments">${list.map((c) => html`<li><button class="at num" data-act="at" data-at="${c.at}" aria-label="Zu ${time(c.at)} springen">${time(c.at)}</button><p><b>${c.name}</b> ${c.body}</p>
      ${canDelete ? html`<button class="icon" data-act="comment-del" data-id="${c.id}" aria-label="Kommentar löschen">${icon("x")}</button>` : ""}</li>`)}</ul>` : ""}
    ${song.team ? "" : html`<form class="say">${canDelete ? "" : html`<input name="name" placeholder="Dein Name" aria-label="Dein Name" maxlength="40" required value="${store.get("name", "")}">`}
      <input name="body" placeholder="Kommentar bei 0:00" aria-label="Kommentar" maxlength="500" required autocomplete="off"><button class="btn btn-ghost">Senden</button></form>`}
    ${canDelete ? html`<p class="small muted" style="margin-top:8px">Kommentare sehen auch alle, mit denen du den Song teilst.</p>` : ""}</div>`;
}

// ---------- Player-Anzeigen ----------
const mini = $("#mini"), big = $("#player");
let tab = "queue", miniKey = "";

export function drawPlayer() {
  const t = P.now(), playing = P.state.playing;
  mini.hidden = !t;
  if (!t) { miniKey = ""; document.body.classList.remove("playing"); if (big.open) big.close(); return; }
  const { song, version: v } = t, key = [song.id, v.id, song.title, song.artist, song.coverUrl?.split("?")[0]].join();
  if (key !== miniKey) {
    miniKey = key;
    mini.innerHTML = html`<button class="what" data-act="big" aria-label="Player öffnen">${cover(song, true)}<span style="min-width:0"><b class="cut">${song.title}</b><span class="sub cut">${song.artist || v.label}</span></span></button>
      <button class="icon only-wide" data-act="prev" aria-label="Zurück">${icon("prev")}</button><button class="icon" data-act="toggle"></button><button class="icon" data-act="next" aria-label="Weiter">${icon("next")}</button>
      <div class="mid num"><span class="t-now"></span>${wave(song, v, false)}<span>${time(v.duration)}</span><input class="vol" type="range" min="0" max="1" step="0.01" value="${P.volume()}" aria-label="Lautstärke"></div><span class="run"></span>`;
  }
  if (big.open) drawBig();
  for (const b of $$('[data-act="toggle"]')) { b.innerHTML = icon(playing ? "pause" : "play"); b.setAttribute("aria-label", playing ? "Pause" : "Abspielen"); }
  document.body.classList.toggle("playing", playing);
  for (const r of $$(".row[data-song]")) r.classList.toggle("now", r.dataset.song === song.id);
  tick();
}

// Das Cover wächst beim Öffnen aus der kleinen Leiste nach vorn und beim Schließen wieder zurück.
const calm = matchMedia("(prefers-reduced-motion: reduce)");
function morph(from, change, to) {
  if (!document.startViewTransition || calm.matches || document.hidden) return change();
  const tag = (el, n) => { if (el) el.style.viewTransitionName = n; };
  tag(from(), "art"); big.classList.add("morph");
  const t = document.startViewTransition(() => { tag(from(), ""); change(); tag(to(), "art"); });
  t.ready.catch(() => {}); t.finished.catch(() => {}).finally(() => { tag(to(), ""); big.classList.remove("morph"); });
}
const small = () => $(".cover", mini), large = () => $(".big .cover", big);
export function openBig() {
  if (big.open || !P.now()) return;
  tab = "queue";
  morph(small, () => { if (!big.open) big.showModal(); big.scrollTop = 0; drawPlayer(); }, large);
}
export const closeBig = () => { if (big.open) morph(large, () => big.close(), small); };
big.addEventListener("cancel", (e) => { e.preventDefault(); closeBig(); }); // Escape oder Zurück-Geste
export function setTab(t) { tab = t; drawPlayer(); }

function drawBig() {
  // Wer gerade einen Kommentar schreibt, wird nicht unterbrochen
  const a = document.activeElement;
  if (big.contains(a) && a.matches(".say input") && a.value) return;
  const { song, version: v } = P.now(), q = P.state.queue, up = q.slice(P.state.index + 1);
  // Das Cover bleibt stehen, solange derselbe Song läuft. So laufen die Animationen ohne Sprung weiter.
  const art = song.id + !!song.link + (song.coverUrl?.split("?")[0] ?? "");
  if (big.dataset.art !== art || !$(".rest", big)) {
    big.innerHTML = html`<div class="in"><div class="bar-top"><button class="icon" data-act="small" aria-label="Player schließen">${icon("close")}</button>
      ${html`<div><button class="icon" data-act="timer" aria-label="Schlaf-Timer" title="Schlaf-Timer">${icon("moon")}</button>${song.link || song.team ? "" : html`<button class="icon" data-act="share" data-kind="song" data-id="${song.id}" aria-label="Song senden">${icon("share")}</button>`}<button class="icon" data-act="menu" data-id="${song.id}" aria-label="Mehr">${icon("more")}</button></div>`}</div>
      <div class="big ${big.dataset.art && big.dataset.art !== art && !big.classList.contains("morph") ? "swap" : ""}"><span class="disc" aria-hidden="true"></span>${cover(song, true)}</div><div class="rest"></div></div>`;
    big.dataset.art = art;
  }
  if (tab === "text" && !song.lyrics) tab = "queue";
  const r = P.state.repeat, vers = song.versions.length > 1 && !song.link && !song.team ? [...song.versions].reverse() : [];
  $(".rest", big).innerHTML = html`<div><p class="title">${song.title}</p><p class="muted">${[song.artist, song.versions.length > 1 || v.label !== "Version 1" ? v.label : "", sound(v)].filter(Boolean).join(" · ")}</p>
      ${vers.length ? html`<div class="chips vers" role="group" aria-label="Version vergleichen">${vers.map((x) => html`<button data-act="ver" data-v="${x.id}" aria-pressed="${x.id === v.id}">${x.label}</button>`)}</div>` : ""}
      <div style="margin-top:18px">${wave(song, v)}<div class="times num"><span class="t-now"></span><span>${time(v.duration)}</span></div><p class="live-say small" aria-live="polite"></p></div>
      <div class="controls" style="margin-top:6px"><button class="icon mode ${P.state.shuffle ? "lit" : ""}" data-act="mode-shuffle" aria-pressed="${P.state.shuffle}" aria-label="Zufällig" title="Zufällig">${icon("shuffle")}</button><button class="icon" data-act="prev" aria-label="Zurück">${icon("prev")}</button><button class="icon play" data-act="toggle"></button><button class="icon" data-act="next" aria-label="Weiter">${icon("next")}</button><button class="icon mode ${r !== "off" ? "lit" : ""}" data-act="mode-repeat" aria-label="${REPEAT[r]}" title="${REPEAT[r]}">${icon(r === "one" ? "repeat1" : "repeat")}</button></div></div>
    <div><div class="seg" role="tablist"><button role="tab" data-act="tab" data-tab="queue" aria-selected="${tab === "queue"}">Als Nächstes</button>
        <button role="tab" data-act="tab" data-tab="talk" aria-selected="${tab === "talk"}">Kommentare</button>${song.lyrics ? html`<button role="tab" data-act="tab" data-tab="text" aria-selected="${tab === "text"}">Songtext</button>` : ""}</div>
      <div style="padding-top:12px">${tab === "text" ? html`<p class="lyrics">${song.lyrics}</p>` : tab === "talk" ? comments(song, v, !song.link && !song.team) : up.length
        ? html`<ul class="rows" style="border:0">${up.map((i, n) => { const r = P.resolve(i); return r && html`<li class="row"><button class="open" data-act="jump" data-i="${P.state.index + 1 + n}">${cover(r.song)}<span style="min-width:0"><b class="cut">${r.song.title}</b><span class="sub cut">${r.song.artist}</span></span></button>
            <button class="icon" data-act="unqueue" data-i="${P.state.index + 1 + n}" aria-label="${r.song.title} aus der Warteschlange nehmen">${icon("x")}</button></li>`; })}</ul>`
        : html`<p class="muted">Danach kommt nichts mehr.</p>`}</div></div>`;
  const tb = $('[data-act="timer"]', big), z = P.sleeping();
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
  }
  for (const e of $$(".t-now")) e.textContent = time(pos);
  mini.style.setProperty("--p", pc + "%");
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
