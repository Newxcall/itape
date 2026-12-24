// Suche für alles: Songs, Songtexte, Playlists, Kommentare und Befehle in einem Fenster (Strg + K).
// Kleine Tippfehler, Umlaute und Groß-/Kleinschreibung sind egal.
import { $, $$, html, icon, time } from "./util.js";
import { cover, mosaic, parseLyrics, plainLyrics } from "./parts.js";

const box = $("#find");
let deps = null, hits = [], sel = 0;
export const setup = (d) => { deps = d; };

// ---------- Finden ----------
// Vereinfachter Text, dazu für jedes Zeichen die Stelle im Original (für die Markierung)
function plain(t) {
  let s = ""; const at = [];
  let i = 0;
  for (const c of String(t ?? "")) { const n = c.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace("ß", "ss"); for (const x of n) { s += x; at.push(i); } i += c.length; }
  at.push(i);
  return { s, at };
}
// Wie viele Buchstaben sind anders? Bricht ab, sobald es zu viele sind. Vertauschte Nachbarn zählen als ein Fehler.
function off(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let p2 = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const r = [i];
    for (let j = 1; j <= b.length; j++) {
      r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) r[j] = Math.min(r[j], p2[j - 2] + 1);
    }
    if (Math.min(...r) > max) return max + 1;
    p2 = p; p = r;
  }
  return p[b.length];
}
// Jedes Wort der Suche muss vorkommen. Liefert Punkte (kleiner = besser) und die Fundstellen, sonst null.
function match(text, words, loose = true) {
  const { s, at } = plain(text), marks = [];
  let score = 0;
  for (const w of words) {
    let i = s.indexOf(w);
    if (i >= 0) {
      const start = [...s.matchAll(/[a-z0-9]+/g)].find((m) => m[0].startsWith(w)); // am Wortanfang ist besser als mittendrin
      if (start) i = start.index;
      score += i === 0 ? 0 : start ? 1 : 2; marks.push([at[i], at[i + w.length]]); continue;
    }
    if (!loose || w.length < 4) return null;
    const max = w.length >= 8 ? 2 : 1; let best = null;
    for (const m of s.matchAll(/[a-z0-9]+/g)) for (const len of [m[0].length, w.length]) { const part = m[0].slice(0, len), d = off(w, part, max); if (d <= max && (!best || d < best.d)) best = { d, i: m.index, len: part.length }; }
    if (!best) return null;
    score += 4 + best.d; marks.push([at[best.i], at[best.i + best.len]]);
  }
  return { score, marks };
}
// Treffer pink markieren
function lit(text, marks) {
  const t = String(text), out = []; let i = 0;
  for (const [a, b] of [...marks].sort((x, y) => x[0] - y[0])) { if (a < i) continue; out.push(t.slice(i, a), html`<mark>${t.slice(a, b)}</mark>`); i = b; }
  return html`${out}${t.slice(i)}`;
}
const best = (l, n) => l.filter(Boolean).sort((a, b) => a.score - b.score).slice(0, n);

function search(q) {
  const { lib, commands, recent, play, open, go } = deps, songs = lib().songs, words = plain(q).s.split(/[^a-z0-9]+/).filter(Boolean);
  const song = (s, m) => ({ score: m?.score ?? 0, pic: cover(s), title: m ? lit(s.title, m.title) : s.title, sub: m ? lit(s.artist, m.artist) : s.artist, hint: "Abspielen", run: () => play(s.id), more: () => open(s.id), name: s.title });
  const cmd = (c, m) => ({ score: m?.score ?? 0, pic: html`<span class="cover find-ic">${icon(c.icon)}</span>`, title: m ? lit(c.label, m.marks) : c.label, sub: c.sub, run: c.run });
  if (!words.length) {
    if (q.trim()) return [];
    return [["Zuletzt gehört", recent().slice(0, 5).map((s) => song(s))], ["Schnell erledigen", commands().filter((c) => c.top).map((c) => cmd(c))]];
  }
  const inSong = (s, loose) => { const t = match(s.title, words, loose); if (t) return song(s, { score: t.score, title: t.marks, artist: [] }); const a = match(s.artist, words, loose); if (a) return song(s, { score: a.score + 3, title: [], artist: a.marks }); return match(s.title + " " + s.artist, words, loose) && song(s, { score: 6, title: words.flatMap((w) => match(s.title, [w], loose)?.marks ?? []), artist: words.flatMap((w) => match(s.artist, [w], loose)?.marks ?? []) }); };
  const text = songs.map((s) => {
    if (!s.lyrics) return null;
    const p = parseLyrics(s.lyrics), lines = p.synced ? p.lines : plainLyrics(s.lyrics).split("\n").filter((x) => x.trim()).map((t) => ({ at: null, text: t }));
    const f = lines.map((l) => ({ l, m: match(l.text, words) })).filter((x) => x.m).sort((a, b) => a.m.score - b.m.score)[0];
    return f && { score: f.m.score, pic: cover(s), title: s.title, sub: lit(f.l.text, f.m.marks), hint: f.l.at === null ? "" : time(f.l.at), run: () => play(s.id, { at: f.l.at ?? 0 }), more: () => open(s.id), name: s.title };
  });
  const lists = lib().playlists.map((p) => { const m = match(p.title, words); return m && { score: m.score, pic: mosaic(p), title: lit(p.title, m.marks), sub: p.songs.length === 1 ? "1 Song" : p.songs.length + " Songs", run: () => go("#/playlist/" + p.id) }; });
  const talk = songs.flatMap((s) => s.comments.map((c) => { const m = match(c.body, words) ?? (match(c.name, words, false) && { score: 5, marks: [] }); return m && { score: m.score, pic: cover(s), title: `${c.name} bei „${s.title}“`, sub: lit(c.body, m.marks), hint: time(c.at), run: () => play(s.id, { at: c.at, version: c.version }), more: () => open(s.id), name: s.title }; }));
  const cmds = commands().map((c) => { const m = match(c.label, words) ?? (match(c.words ?? "", words) && { score: 5, marks: [] }); return m && cmd(c, m); });
  const found = [["Songs", best(songs.map((s) => inSong(s, true)), 6)], ["Im Songtext", best(text, 4)], ["Playlists und Projekte", best(lists, 4)], ["Kommentare", best(talk, 4)], ["Schnell erledigen", best(cmds, 4)]];
  // Was genauer passt, steht oben. Bei gleicher Güte bleibt die Reihenfolge.
  return found.filter(([, l]) => l.length).map((g, i) => ({ g, i })).sort((a, b) => Math.floor(a.g[1][0].score / 4) - Math.floor(b.g[1][0].score / 4) || a.i - b.i).map((x) => x.g);
}

// ---------- Anzeigen ----------
const input = () => $("#find-q");
function draw() {
  const q = input().value, groups = search(q);
  if (q.trim()) groups.push([groups.length ? "Woanders suchen" : "", [{ pic: html`<span class="cover find-ic">${icon("globe")}</span>`, title: html`„${q.trim()}“ in Discover suchen`, sub: "Songs von anderen", run: () => deps.discover(q.trim()) }]]);
  hits = groups.flatMap(([, l]) => l); sel = 0;
  let n = 0;
  $("#find-list").innerHTML = html`${q.trim() && groups.length === 1 ? html`<p class="muted find-none">Nichts gefunden.</p>` : ""}${groups.filter(([, l]) => l.length).map(([t, l]) => html`<div role="group" aria-label="${t || "Woanders suchen"}">${t ? html`<h2>${t}</h2>` : ""}${l.map((h) => { const i = n++; return html`<div class="hit" role="option" id="hit-${i}" data-i="${i}" aria-selected="false">${h.pic}<span class="hit-text"><b class="cut">${h.title}</b><span class="sub cut">${h.sub}</span></span><span class="hit-hint num">${h.hint ?? ""}</span>${h.more ? html`<button class="icon" data-more="${i}" tabindex="-1" aria-label="${h.name} öffnen" title="Songseite öffnen">${icon("back")}</button>` : ""}</div>`; })}</div>`)}`;
  $("#find-list").scrollTop = 0; mark();
}
function mark(scroll) {
  $$(".hit", box).forEach((e, i) => e.setAttribute("aria-selected", i === sel));
  const e = $("#hit-" + sel);
  if (e) input().setAttribute("aria-activedescendant", e.id); else input().removeAttribute("aria-activedescendant");
  if (scroll) e?.scrollIntoView({ block: "nearest" });
}
export function open(q = "") {
  if (box.open) return input().select();
  box.innerHTML = html`<div class="find-top">${icon("search")}<input id="find-q" type="text" enterkeyhint="search" placeholder="Songs, Songtexte, Playlists, Kommentare" aria-label="Alles durchsuchen" role="combobox" aria-expanded="true" aria-controls="find-list" autocomplete="off" autocapitalize="off" spellcheck="false" value="${q}"><button class="find-x" data-x>Schließen</button></div><div id="find-list" role="listbox" aria-label="Treffer"></div>`;
  box.showModal(); input().focus(); draw();
}
export const close = () => { if (box.open) box.close(); };
const run = (i, more) => { const h = hits[i]; if (!h) return; close(); (more ? h.more : h.run)(); };

box.addEventListener("input", draw);
box.addEventListener("keydown", (e) => {
  const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (d && hits.length) { e.preventDefault(); sel = (sel + d + hits.length) % hits.length; mark(true); }
  if (e.key === "Enter" && !e.isComposing && e.target === input()) { e.preventDefault(); run(sel); }
});
box.addEventListener("click", (e) => {
  if (e.target === box || e.target.closest("[data-x]")) return close();
  const m = e.target.closest("[data-more]"), h = e.target.closest(".hit");
  if (m) run(+m.dataset.more, true); else if (h) run(+h.dataset.i);
});
box.addEventListener("pointermove", (e) => { const h = e.target.closest(".hit"); if (h && e.pointerType === "mouse" && +h.dataset.i !== sel) { sel = +h.dataset.i; mark(); } });
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); if (deps && deps.ready()) open(); } });
