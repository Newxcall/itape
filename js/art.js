// Farbverläufe als Cover für Songs ohne Bild.
const COLORS = [
  ["#f2a65a", "#d1495b", "#2d1e3e"], ["#8ecae6", "#2a6f97", "#0b2239"], ["#c9d6a3", "#5f7f4e", "#1d2b23"], ["#f4d8cd", "#d88c9a", "#5b3758"],
  ["#f7d06b", "#e07a3f", "#7a2e1d"], ["#9ad1c3", "#2f7f79", "#12303a"], ["#e8e4da", "#a9a294", "#3f3c38"], ["#f08a8a", "#b3263a", "#250c14"],
  ["#b9c4f0", "#5a6fb8", "#1d2448"], ["#f3c1a5", "#6f8fa8", "#22384c"], ["#d7e36f", "#4f9d69", "#143a3a"], ["#8f98a3", "#3d444d", "#0f1114"],
];
export const COUNT = COLORS.length;
export const random = (not) => { const n = Math.floor(Math.random() * (COUNT - 1)); return n >= not ? n + 1 : n; };
// Derselbe Song bekommt immer denselben Verlauf.
export const of = (id) => [...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COUNT;

const done = [];
function make(n) {
  const S = 640, c = document.createElement("canvas"), g = c.getContext("2d"), [a, b, d] = COLORS[n];
  let seed = n * 97 + 13; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5; i++) r();
  c.width = c.height = S; g.fillStyle = b; g.fillRect(0, 0, S, S);
  // Helle und dunkle Seite liegen sich gegenüber, die Richtung ist bei jedem Verlauf anders
  const t = r() * Math.PI * 2, spot = (color, w, size) => {
    const x = S / 2 + Math.cos(w) * S * 0.48, y = S / 2 + Math.sin(w) * S * 0.48, f = g.createRadialGradient(x, y, 0, x, y, S * size);
    f.addColorStop(0, color); f.addColorStop(0.35, color + "c0"); f.addColorStop(1, color + "00"); g.fillStyle = f; g.fillRect(0, 0, S, S);
  };
  spot(d, t, 1.05); spot(a, t + Math.PI + (r() - 0.5), 0.8); spot(b, t + Math.PI / 2, 0.45);
  // Feines Korn, sonst sieht man Streifen
  const p = g.getImageData(0, 0, S, S);
  for (let i = 0; i < p.data.length; i += 4) { const k = (Math.random() - 0.5) * 14; p.data[i] += k; p.data[i + 1] += k; p.data[i + 2] += k; }
  g.putImageData(p, 0, 0);
  const blob = new Blob([Uint8Array.from(atob(c.toDataURL("image/jpeg", 0.85).split(",")[1]), (x) => x.charCodeAt(0))], { type: "image/jpeg" });
  return { blob, url: URL.createObjectURL(blob) };
}
const get = (n) => done[n] ??= make(n);
export const url = (n) => get(n).url;
export const blob = (n) => get(n).blob;
