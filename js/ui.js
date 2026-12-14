/* Shared UI primitives: escaping, ids, avatars, toasts, bottom sheet, render hooks. */

export function esc(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function uid(prefix) {
  return (prefix || "id") + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

export function icon(name, cls) {
  return `<svg class="ic ${cls || ""}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
}

export function initials(name) {
  const clean = String(name || "?").trim();
  if (!clean) return "?";
  return clean.split(/\s+/).slice(0, 2).map((p) => p.charAt(0)).join("").toUpperCase();
}

const AV_GRADIENTS = [
  "linear-gradient(140deg,#B02A5B,#E0729B)",
  "linear-gradient(140deg,#0E7C6B,#4FBFA9)",
  "linear-gradient(140deg,#7A4E00,#D9A23C)",
  "linear-gradient(140deg,#3B4A9E,#7E8CE0)",
  "linear-gradient(140deg,#8A1F49,#C9568B)",
  "linear-gradient(140deg,#2E6A7A,#69B3C4)"
];

export function gradientFor(name) {
  let h = 0;
  const s = String(name || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973;
  return AV_GRADIENTS[h % AV_GRADIENTS.length];
}

export function paintAvatar(el, name) {
  if (!el) return;
  el.textContent = initials(name);
  el.style.background = gradientFor(name);
}

/* ---------- render + navigation hooks (set by main.js) ---------- */
let renderFn = () => {};
let navFn = () => {};

export function onRender(fn) { renderFn = fn; }
export function refresh() { renderFn(); }
export function onNavigate(fn) { navFn = fn; }
export function go(view) { navFn(view); }

/* ---------- toast ---------- */
export function toast(message) {
  const host = document.getElementById("toasts");
  if (!host) return;
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = message;
  host.appendChild(el);
  setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .25s"; }, 2200);
  setTimeout(() => el.remove(), 2600);
}

/* ---------- bottom sheet / dialog ---------- */
let sheetLastFocus = null;

export function openSheet(opts) {
  const scrim = document.getElementById("scrim");
  const body = document.getElementById("sheetBody");
  const foot = document.getElementById("sheetFoot");
  document.getElementById("sheetTitle").textContent = opts.title || "";
  body.innerHTML = "";
  foot.innerHTML = "";
  if (opts.node) body.appendChild(opts.node);
  else if (opts.html) body.innerHTML = opts.html;
  (opts.actions || []).forEach((a) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn " + (a.cls || "btn-outline");
    b.textContent = a.label;
    b.addEventListener("click", () => {
      if (a.onClick) a.onClick();
      if (a.close !== false) closeSheet();
    });
    foot.appendChild(b);
  });
  foot.hidden = !(opts.actions && opts.actions.length);
  sheetLastFocus = document.activeElement;
  scrim.hidden = false;
  const first = scrim.querySelector("button, input, textarea, select");
  if (first) first.focus();
}

export function closeSheet() {
  const scrim = document.getElementById("scrim");
  if (!scrim) return;
  scrim.hidden = true;
  if (sheetLastFocus && sheetLastFocus.focus) sheetLastFocus.focus();
}

export function sheetOpen() {
  const scrim = document.getElementById("scrim");
  return scrim ? !scrim.hidden : false;
}
