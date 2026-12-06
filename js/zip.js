// ZIP-Datei ohne Komprimierung (Musik und Bilder sind schon gepackt). Baut nur Teile auf, die Datei entsteht als Blob.
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Dateinamen ohne Zeichen, die Windows nicht mag
export const clean = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/[. ]+$/, "").trim().slice(0, 80) || "Ohne Titel";

export class Zip {
  constructor() { this.parts = []; this.dir = []; this.at = 0; this.names = new Set(); }
  // Gleiche Namen bekommen eine Nummer
  unique(name) {
    let n = name, i = 2;
    const dot = name.lastIndexOf("."), base = dot > name.lastIndexOf("/") ? name.slice(0, dot) : name, ext = base === name ? "" : name.slice(dot);
    while (this.names.has(n.toLowerCase())) n = `${base} (${i++})${ext}`;
    this.names.add(n.toLowerCase());
    return n;
  }
  async add(name, data) {
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(await data.arrayBuffer());
    const file = new TextEncoder().encode(this.unique(name)), crc = crc32(bytes), d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    if (this.at + bytes.length > 0xfffffff0) throw new Error("Die Sicherung wird größer als 4 GB. Nimm nur die aktuellen Versionen.");
    const h = new DataView(new ArrayBuffer(30));
    [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, time, 2], [12, date, 2], [14, crc, 4], [18, bytes.length, 4], [22, bytes.length, 4], [26, file.length, 2], [28, 0, 2]].forEach(([o, v, n]) => n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    this.parts.push(h.buffer, file, bytes);
    this.dir.push({ file, crc, size: bytes.length, time, date, at: this.at });
    this.at += 30 + file.length + bytes.length;
  }
  blob() {
    const start = this.at, out = [...this.parts];
    let len = 0;
    for (const e of this.dir) {
      const c = new DataView(new ArrayBuffer(46));
      [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, e.time, 2], [14, e.date, 2], [16, e.crc, 4], [20, e.size, 4], [24, e.size, 4], [28, e.file.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, e.at, 4]].forEach(([o, v, n]) => n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
      out.push(c.buffer, e.file); len += 46 + e.file.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, this.dir.length, 2], [10, this.dir.length, 2], [12, len, 4], [16, start, 4], [20, 0, 2]].forEach(([o, v, n]) => n === 4 ? end.setUint32(o, v, true) : end.setUint16(o, v, true));
    out.push(end.buffer);
    return new Blob(out, { type: "application/zip" });
  }
}
