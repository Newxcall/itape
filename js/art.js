// Farbverläufe als Cover für Songs ohne Bild (app/art/0.jpg bis 11.jpg).
export const COUNT = 12;
export const random = (not) => { const n = Math.floor(Math.random() * (COUNT - 1)); return n >= not ? n + 1 : n; };
// Derselbe Song bekommt immer denselben Verlauf.
export const of = (id) => [...String(id)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COUNT;
export const url = (n) => new URL(`../art/${n}.jpg`, import.meta.url).href;
export const blob = async (n) => {
  const r = await fetch(url(n)).catch(() => null);
  if (!r?.ok) throw new Error("Keine Verbindung zum Internet.");
  return r.blob();
};
