// Kleine Helfer: sicheres HTML, Zeiten, Hinweise, Auswahlblätter.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// html`...` macht eingesetzte Texte automatisch unschädlich (niemand kann über Titel oder Kommentare Code einschleusen).
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(esc).join("") : v === null || v === undefined || v === false ? ""
  : String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
export const html = (t, ...v) => new Safe(t.reduce((a, s, i) => a + esc(v[i - 1]) + s));
export const icon = (n) => html`<svg aria-hidden="true"><use href="#i-${n}"/></svg>`;

export const time = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
export const mb = (b) => (b / 1048576).toLocaleString("de-DE", { maximumFractionDigits: b < 1e8 ? 1 : 0 }) + " MB";
export const store = {
  get(k, d = null) { try { return JSON.parse(localStorage.getItem("tapes." + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("tapes." + k, JSON.stringify(v)); } catch { /* Speicher voll: dann eben nicht */ } },
  del(k) { localStorage.removeItem("tapes." + k); },
};

let toastTimer;
export function toast(msg) {
  const t = $("#toast");
  // Offene Dialoge liegen über der Seite, darum wandert der Hinweis hinein.
  (($$("dialog[open]").pop()) ?? document.body).append(t);
  t.textContent = msg; t.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 3200);
}

// Blatt von unten (am PC: Fenster in der Mitte). Schließen per Tippen daneben oder Escape.
const sheet = $("#sheet");
export const closeSheet = () => { if (sheet.open) sheet.close(); };
sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });
sheet.addEventListener("close", () => { const t = $("#toast"); if (sheet.contains(t)) document.body.append(t); });
export function openSheet(content) {
  const t = $("#toast"); if (sheet.contains(t)) document.body.append(t);
  sheet.innerHTML = content;
  if (!sheet.open) sheet.showModal();
  return sheet;
}

export function menu(title, items) {
  const list = items.filter(Boolean);
  openSheet(html`<h2>${title}</h2><div class="menu">${list.map((x, i) => html`<button type="button" data-i="${i}" class="${x.bad ? "bad" : ""}">${x.label}</button>`)}</div>`);
  $(".menu", sheet).onclick = (e) => { const b = e.target.closest("[data-i]"); if (b) { closeSheet(); list[b.dataset.i].run(); } };
}

// Formular im Blatt. save() darf einen Fehler werfen, dann bleibt das Blatt mit der Meldung offen.
export function form(title, fields, button, save, danger = false, no = "Abbrechen") {
  openSheet(html`<form><h2>${title}</h2>${fields}<p class="err" role="alert"></p><div class="row-btns">
    <button class="btn ${danger ? "btn-danger" : "btn-main"}">${button}</button><button type="button" class="btn btn-ghost" data-x>${no}</button></div></form>`);
  const f = $("form", sheet), b = $(".btn", f);
  $("[data-x]", f).onclick = closeSheet;
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (b.disabled) return;
    b.disabled = true; $(".err", f).textContent = "";
    try { await save(new FormData(f)); if (sheet.contains(f)) closeSheet(); } catch (x) { $(".err", f).textContent = x.message; }
    b.disabled = false;
  };
}
export const field = (label, name, value = "", extra = "") => html`<label class="field"><span>${label}</span><input name="${name}" value="${value}" ${extra} autocomplete="off"></label>`;
