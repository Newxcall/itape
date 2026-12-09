// Dateinamen von Exporten verstehen: „Regen v3.wav“ gehört zum Song „Regen“, die Version heißt „v3“.
// Ohne Bildschirm-Teile, damit es sich auch ohne Browser prüfen lässt.

// Anhänge am Ende, die nur die Version beschreiben (auch mehrere: „Regen - Mix 2 final“)
const TAG = /(?:^|[\s\-–_.(\[]+)(v(?:er(?:sion)?)?\.?\s?\d+|mix\s?\d*|master(?:ed)?|final|demo|bounce|rough|draft|edit|rev\s?\d+|take\s?\d+|\(\d+\)|\d{4}-\d{2}-\d{2}|\d{6,8}|\d{1,3})[)\]]?\s*$/i;
const base = (file) => String(file).replace(/^.*[\\/]/, "").replace(/\.[a-z0-9]{2,5}$/i, "");

/** Titel und Versions-Anhänge aus einem Dateinamen. Mit bare = false bleiben bloße Zahlen am Ende Teil des Titels („Summer 69“). */
export function splitName(file, bare = true) {
  let n = base(file).replace(/_+/g, " ").replace(/\s+/g, " ").trim();
  const tags = [];
  for (let m; (m = n.match(TAG)) && m.index > 0 && (bare || !/^\d{1,3}$/.test(m[1]));) { tags.unshift(m[1]); n = n.slice(0, m.index).trim(); }
  return { title: n.replace(/[\s\-–.]+$/, "") || n, tags };
}

/** Zum Vergleichen: klein, ohne Akzente und Satzzeichen. */
export const norm = (s) => String(s).toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss").normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Der passende eigene Song oder null. Der ganze Name zählt zuerst („Summer 69“), längere Titel gewinnen („Regen II“ vor „Regen“). */
export function matchSong(file, songs) {
  const t = norm(splitName(file).title), full = norm(base(file).replace(/_+/g, " "));
  if (!t) return null;
  const list = [...songs].sort((a, b) => norm(b.title).length - norm(a.title).length);
  return list.find((s) => norm(s.title) === full) ?? list.find((s) => norm(s.title) === t)
    ?? list.find((s) => norm(s.title).length >= 3 && full.startsWith(norm(s.title) + " ") && norm(splitName(file, false).title) !== full) ?? null;
}

/** Titel für einen neuen Song aus dem Dateinamen */
export const newTitle = (file) => splitName(file, false).title;

/** Name der neuen Version: aus dem Anhang, sonst „Version n“. */
export function versionLabel(file, count, title = "") {
  // Was nach dem Songtitel kommt, beschreibt die Version („Summer 69 v2“ → „v2“)
  const n = base(file).replace(/_+/g, " ").trim();
  let rest = null;
  if (title) for (let i = 1; i <= n.length; i++) if (norm(n.slice(0, i)) === norm(title) && !/[a-z0-9äöüß]/i.test(n[i] ?? " ")) { rest = n.slice(i); break; }
  const tags = (rest === null ? splitName(file).tags : splitName("x " + rest).tags).map((t) => {
    const num = t.match(/^\(?(\d{1,3})\)?$/);
    if (num) return "Version " + num[1];
    if (/^v(?:er(?:sion)?)?\.?\s?\d+$/i.test(t)) return "v" + t.match(/\d+/)[0];
    return t.charAt(0).toUpperCase() + t.slice(1);
  });
  return (tags.join(" ") || "Version " + (count + 1)).slice(0, 60);
}

/** Was nach dem gemeinsamen Titel kommt („Phase - Newcall 1.3“ → „1.3“), sonst der ganze Titel. */
export function suffixOf(title, base) {
  const t = String(title).trim();
  for (let i = 1; i <= t.length; i++) if (norm(t.slice(0, i)) === norm(base) && !/[a-z0-9äöüß]/i.test(t[i] ?? " ")) return t.slice(i).replace(/^[\s\-–_.:(\[]+|[\s)\]]+$/g, "") || "";
  return t;
}

/** Eigene Songs, die nach Versionen eines Songs aussehen („Phase 1.3“, „Phase 1.4“ …). Jede Gruppe: { base, songs } (neueste zuerst). */
export function versionGroups(songs) {
  const by = new Map();
  for (const s of songs) {
    const { title, tags } = splitName(s.title + ".wav");
    const key = norm(title);
    if (!key || key.length < 2) continue;
    if (!by.has(key)) by.set(key, { base: title, songs: [], tagged: 0 });
    const g = by.get(key); g.songs.push(s); if (tags.length) g.tagged++;
  }
  return [...by.values()].filter((g) => g.songs.length > 1 && g.tagged >= g.songs.length - 1)
    .map((g) => ({ base: g.base, songs: g.songs.sort((a, b) => b.created - a.created) }));
}
