// Bewegungen: Seitenwechsel, Reiter, Markierungen und kleine Rückmeldungen. Wer im Gerät „Bewegung reduzieren“ eingeschaltet hat, sieht keine.
import { $, $$ } from "./util.js";
const calm = matchMedia("(prefers-reduced-motion: reduce)"), EASE = "cubic-bezier(.2, .85, .25, 1)";
const run = (el, frames, o) => calm.matches || !el?.animate ? null : el.animate(frames, { duration: 340, easing: EASE, fill: "backwards", ...o });

// Seite kommt von rechts (tiefer hinein) oder von links (zurück), Zeile für Zeile leicht versetzt
let stack = [], page = null, from = null;
export function enter(main, route) {
  const back = stack.length > 1 && stack.at(-2) === route;
  if (back) stack.pop(); else stack = [...stack, route].slice(-40);
  page = { at: performance.now(), x: stack.length < 2 && !back ? 0 : back ? -26 : 26, rect: from && performance.now() - from.at < 900 ? from.rect : null };
  from = null; again(main);
}
// Baut sich die Seite währenddessen neu auf (frische Daten), läuft die Bewegung an derselben Stelle weiter
export function again(main) {
  if (!page) return;
  const t = performance.now() - page.at;
  if (t > 700) { page = null; return; }
  const go = (el, frames, delay) => { const a = run(el, frames, { delay }); if (a && t > 4) a.currentTime = t; };
  const art = page.rect && $(".split .art .cover", main), r = art?.getBoundingClientRect();
  if (r?.width) { // das angetippte Bild wächst an seinen neuen Platz
    const o = page.rect, a = run(art, [{ transformOrigin: "0 0", transform: `translate(${o.x - r.x}px, ${o.y - r.y}px) scale(${o.width / r.width})` }, { transformOrigin: "0 0", transform: "none" }], { duration: 420 });
    if (a && t > 4) a.currentTime = t;
  }
  let n = 0;
  const parts = $$(".page > *, .split > .side > *, .split > .art, .blank, .login", main).filter((e) => !e.matches(".tabs, .sr") && !(r?.width && e.matches(".art")));
  for (const e of parts) {
    const items = $$(":scope .rows > li, :scope .tiles > li, :scope .quick > li", e).filter((x) => !x.closest("[hidden], details")).slice(0, 14);
    go(e, [{ opacity: 0, transform: `translateX(${page.x}px)` }, { opacity: 1, transform: "none" }], Math.min(n++, 6) * 32);
    items.forEach((x, i) => go(x, [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], 40 + Math.min(n, 6) * 24 + i * 22));
  }
}
addEventListener("click", (e) => { const c = e.target.closest?.("#main a")?.querySelector(".cover:not(.face)"); from = c ? { at: performance.now(), rect: c.getBoundingClientRect() } : null; }, true);

// Nachgeladene Liste
export const list = (box) => $$(".rows > li, .tiles > li", box).slice(0, 16).forEach((x, i) => run(x, [{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { delay: i * 22 }));

// Markierung (Strich unter dem Reiter, Fläche im Menü) gleitet vom alten zum neuen Platz
export function glide(el, old, pseudo) {
  const r = el?.getBoundingClientRect();
  if (!old?.width || !r?.width) return;
  run(el, [{ transformOrigin: "0 0", transform: `translate(${old.x - r.x}px, ${old.y - r.y}px) scaleX(${old.width / r.width})` }, { transformOrigin: "0 0", transform: "none" }], { pseudoElement: pseudo, duration: 300 });
}
// Inhalt eines Reiters kommt aus der Richtung, in die man wechselt
export const pane = (el, dir) => run(el, [{ opacity: 0, transform: `translateX(${dir * 22}px)` }, { opacity: 1, transform: "none" }], { duration: 300 });
export const pop = (el, start = 0.6) => run(el, [{ transform: `scale(${start})` }, { transform: "scale(1.14)", offset: 0.55 }, { transform: "none" }], { duration: 320, easing: "ease-out" });
export const rise = (el, y = 10) => run(el, [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: "none" }], { duration: 320 });
