// Nutzung ohne Konto: Songs liegen nur in diesem Browser (IndexedDB). Gleiche Aktionen wie auf dem Server, nur ohne Teilen.
export const LIMIT = 20;
const MAX_VERSIONS = 5;
let db, data, urls = new Map();

const open = () => db ??= new Promise((ok, no) => {
  const r = indexedDB.open("itape", 1);
  r.onupgradeneeded = () => { r.result.createObjectStore("files"); r.result.createObjectStore("data"); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { db = null; no(new Error("Dieser Browser kann hier nichts speichern. Melde dich an, um iTape zu nutzen.")); };
});
async function run(name, mode, f) {
  const t = (await open()).transaction(name, mode), r = f(t.objectStore(name));
  return new Promise((ok, no) => {
    t.oncomplete = () => ok(r?.result);
    t.onabort = t.onerror = () => no(new Error(t.error?.name === "QuotaExceededError" ? "Auf diesem Gerät ist kein Platz mehr." : "Speichern auf diesem Gerät hat nicht geklappt."));
  });
}
// Immer frisch lesen: Ein zweiter Tab könnte etwas geändert haben.
const load = async () => data = await run("data", "readonly", (s) => s.get("lib")) ?? { songs: [], playlists: [] };
const save = () => run("data", "readwrite", (s) => s.put(data, "lib"));
const file = (path) => run("files", "readonly", (s) => s.get(path));
async function drop(paths) {
  for (const p of paths.filter(Boolean)) { await run("files", "readwrite", (s) => s.delete(p)); if (urls.has(p)) URL.revokeObjectURL(urls.get(p)); urls.delete(p); }
}
async function urlOf(path) {
  if (!path) return null;
  if (!urls.has(path)) { const b = await file(path); if (!b) return null; urls.set(path, URL.createObjectURL(b)); }
  return urls.get(path);
}
const fail = (m, extra) => { throw Object.assign(new Error(m), extra); };
const now = () => Date.now() / 1000;
const song = (id) => data.songs.find((s) => s.id === id) ?? fail("Song nicht gefunden.");
const withVersion = (id) => data.songs.find((s) => s.versions.some((v) => v.id === id)) ?? fail("Version nicht gefunden.");
const name = (v, what) => String(v ?? "").trim().slice(0, 200) || fail(what);
const version = (b, label) => ({ id: crypto.randomUUID(), label: b.label || label, path: b.path, ext: b.path.split(".").pop(), size: b.size ?? 0, duration: b.duration, peaks: b.peaks, tone: b.tone || "", bpm: b.bpm || 0, loud: b.loud ?? null, created: now() });

const actions = {
  async library() {
    const songs = [];
    for (const s of data.songs) {
      const versions = [];
      for (const v of s.versions) versions.push({ ...v, url: await urlOf(v.path) });
      songs.push({ stage: "", ...s, versions, coverUrl: await urlOf(s.cover) });
    }
    return { songs, playlists: data.playlists, shares: [], plan: { limit: LIMIT, local: true }, used: data.songs.flatMap((s) => s.versions).reduce((a, v) => a + v.size, 0) };
  },
  async song_create(b) {
    if (data.songs.length >= LIMIT) { await drop([b.path, b.cover]); fail(`Ohne Konto gehen ${LIMIT} Songs.`, { status: 402 }); }
    const v = version(b, "Version 1"), s = { id: crypto.randomUUID(), title: name(b.title, "Der Song braucht einen Titel."), artist: b.artist ?? "", notes: b.notes ?? "", lyrics: b.lyrics ?? "", cover: b.cover ?? null, current: v.id, fav: false, created: now(), versions: [v], comments: [] };
    data.songs.unshift(s); await save();
    navigator.storage?.persist?.();
    return { id: s.id, version: v.id };
  },
  async song_update(b) {
    const s = song(b.id), old = s.cover;
    if (b.title !== undefined) s.title = name(b.title, "Der Song braucht einen Titel.");
    for (const k of ["artist", "notes", "fav", "lyrics", "stage"]) if (b[k] !== undefined) s[k] = b[k];
    if (b.auto !== undefined) { s.auto = !!b.auto; if (s.auto) s.current = s.versions[0].id; }
    if (b.cover) s.cover = b.cover;
    await save();
    if (old && old !== s.cover) await drop([old]);
  },
  async song_delete(b) {
    const s = song(b.id);
    data.songs = data.songs.filter((x) => x !== s);
    for (const p of data.playlists) p.songs = p.songs.filter((x) => x !== s.id);
    await save(); await drop([s.cover, ...s.versions.map((v) => v.path)]);
  },
  async version_add(b) {
    const s = song(b.song);
    if (s.versions.length >= MAX_VERSIONS) { await drop([b.path]); fail(`Mehr als ${MAX_VERSIONS} Versionen gehen nicht. Lösche zuerst eine alte.`); }
    const v = version(b, "Version " + (s.versions.length + 1));
    s.versions.unshift(v); if (s.auto !== false) s.current = v.id; await save();
    return { id: v.id };
  },
  async version_update(b) {
    const s = withVersion(b.id);
    if (b.label !== undefined) s.versions.find((v) => v.id === b.id).label = name(b.label, "Die Version braucht einen Namen.");
    if (b.current) { s.current = b.id; s.auto = b.id === s.versions[0].id; }
    if (b.loud !== undefined) Object.assign(s.versions.find((v) => v.id === b.id), { tone: b.tone || "", bpm: b.bpm || 0, loud: b.loud ?? null });
    await save();
  },
  async version_delete(b) {
    const s = withVersion(b.id), v = s.versions.find((x) => x.id === b.id);
    if (s.versions.length < 2) fail("Das ist die einzige Version. Lösche stattdessen den ganzen Song.");
    s.versions = s.versions.filter((x) => x !== v);
    s.comments = s.comments.filter((c) => c.version !== v.id);
    if (s.current === v.id) s.current = s.versions[0].id;
    await save(); await drop([v.path]);
  },
  async playlist_save(b) {
    const title = name(b.title, "Die Playlist braucht einen Namen."), songs = [...new Set(b.songs)];
    let p = data.playlists.find((x) => x.id === b.id);
    if (p) Object.assign(p, { title, songs }); else data.playlists.unshift(p = { id: crypto.randomUUID(), title, songs, kind: "", release: null });
    if (b.kind !== undefined) Object.assign(p, { kind: ["album", "ep", "projekt"].includes(b.kind) ? b.kind : "", release: Number(b.release) > 0 ? Number(b.release) : null });
    await save();
    return { id: p.id };
  },
  async playlist_delete(b) { data.playlists = data.playlists.filter((p) => p.id !== b.id); await save(); },
  async comment_add(b) {
    withVersion(b.version).comments.push({ id: crypto.randomUUID(), version: b.version, name: b.name || "Ich", at: b.at, body: name(b.body, "Bitte schreib etwas."), owner: true });
    await save();
  },
  async comment_done(b) { for (const s of data.songs) for (const c of s.comments) if (c.id === b.id) c.done = !!b.done; await save(); },
  async comment_praise(b) { for (const s of data.songs) for (const c of s.comments) if (c.id === b.id) c.praise = !!b.praise; await save(); },
  async marks_save(b) {
    const v = withVersion(b.version).versions.find((x) => x.id === b.version);
    v.marks = (Array.isArray(b.marks) ? b.marks : []).slice(0, 30).map((m) => ({ at: Math.max(0, Number(m.at) || 0), label: String(m.label ?? "").trim().slice(0, 30) })).filter((m) => m.label).sort((a, c) => a.at - c.at);
    await save();
  },
  async comment_delete(b) { for (const s of data.songs) s.comments = s.comments.filter((c) => c.id !== b.id); await save(); },
};

let chain = Promise.resolve(); // nacheinander, damit sich zwei Änderungen nicht überschreiben
export const call = (action, body) => chain = chain.catch(() => {}).then(async () => {
  if (!actions[action]) fail("Dafür brauchst du ein Konto.", { needAccount: true });
  await load();
  return await actions[action](body) ?? { ok: true };
});
export async function upload(kind, blob, ext) {
  const path = `${kind}/${crypto.randomUUID()}.${ext}`;
  await run("files", "readwrite", (s) => s.put(blob, path));
  return path;
}

// Nach dem Anmelden: Songs samt Versionen und Kommentaren ins Konto übernehmen. Hier wird ein Song erst gelöscht, wenn er oben angekommen ist.
export const count = async () => { try { return (await load()).songs.length; } catch { return 0; } };
export async function moveTo(remote, send, step) {
  await load();
  const all = [...data.songs].reverse(), lists = structuredClone(data.playlists), ids = {};
  let done = false;
  try {
    for (const [i, s] of all.entries()) {
      const versions = [...s.versions].reverse(), map = {};
      let made;
      try {
        for (const [n, v] of versions.entries()) {
          const blob = await file(v.path), pic = !n && s.cover && await file(s.cover), up = (p) => step((i + (n + p) / versions.length) / all.length);
          const cover = pic ? await send("cover", pic, "jpg") : null, path = await send("audio", blob, v.ext, up, { version: n > 0 });
          const info = { path, label: v.label, duration: v.duration, peaks: v.peaks, tone: v.tone, bpm: v.bpm, loud: v.loud };
          if (n) map[v.id] = (await remote("version_add", { song: made, ...info })).id;
          else { const r = await remote("song_create", { title: s.title, artist: s.artist, notes: s.notes, lyrics: s.lyrics, cover, ...info }); made = r.id; map[v.id] = r.version; }
        }
        await remote("version_update", { id: map[s.current], current: true });
        if (s.fav || s.stage) await remote("song_update", { id: made, fav: s.fav, stage: s.stage });
        for (const c of s.comments) { const r = await remote("comment_add", { version: map[c.version], name: c.name, at: c.at, body: c.body }); if (c.done) await remote("comment_done", { id: r.id, done: true }); if (typeof c.praise === "boolean") await remote("comment_praise", { id: r.id, praise: c.praise }).catch(() => {}); }
        for (const v of s.versions) if (v.marks?.length) await remote("marks_save", { version: map[v.id], marks: v.marks });
      } catch (e) { if (made) await remote("song_delete", { id: made }).catch(() => {}); throw e; } // nichts Halbes oben lassen
      ids[s.id] = made;
      await call("song_delete", { id: s.id });
    }
    done = true;
  } finally {
    for (const p of lists) {
      const songs = p.songs.map((x) => ids[x]).filter(Boolean);
      if (songs.length || done) { await remote("playlist_save", { title: p.title, songs }); if (done) await call("playlist_delete", { id: p.id }); }
    }
  }
}
