/* Boot: theme, language, routing, app chrome. */
import { t, setLang as setI18nLang, applyI18n, LANGS, langName } from "./i18n.js";
import { state, load, save } from "./store.js";
import { onRender, onNavigate, refresh, go, openSheet, closeSheet, sheetOpen } from "./ui.js";
import * as authView from "./views/auth.js";
import * as pendingView from "./views/pending.js";
import * as feedView from "./views/feed.js";
import * as messagesView from "./views/messages.js";
import * as assistantView from "./views/assistant.js";
import * as profileView from "./views/profile.js";
import * as settingsView from "./views/settings.js";

const VIEWS = {
  auth: authView,
  pending: pendingView,
  home: feedView,
  messages: messagesView,
  assistant: assistantView,
  profile: profileView,
  settings: settingsView
};

const NAV_VIEWS = ["home", "messages", "assistant", "profile", "settings"];
let current = "auth";

/* ---------- theme ---------- */
const mqDark = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function resolvedTheme() {
  if (state.theme === "dark" || state.theme === "light") return state.theme;
  return mqDark && mqDark.matches ? "dark" : "light";
}

function applyTheme() {
  const resolved = resolvedTheme();
  document.documentElement.setAttribute("data-theme", resolved);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", resolved === "dark" ? "#12100F" : "#FAF7F5");
  const use = document.querySelector("#themeIcon use");
  if (use) use.setAttribute("href", resolved === "dark" ? "#i-sun" : "#i-moon");
}

/* ---------- chrome ---------- */
function renderChrome() {
  const signedIn = Boolean(state.user.name);
  document.body.classList.toggle("guest", !signedIn);
  applyI18n(document);

  const mark = document.getElementById("brandMark");
  if (mark) mark.textContent = state.lang === "ar" ? "و" : "W";
  const langLabel = document.getElementById("langLabel");
  if (langLabel) langLabel.textContent = langName(state.lang);
  const foot = document.getElementById("sideFoot");
  if (foot) foot.textContent = t("brandTag");
  const rules = document.getElementById("railRules");
  if (rules) rules.textContent = t("aiAnsSafety");

  document.querySelectorAll("[data-go]").forEach((b) => {
    if (b.getAttribute("data-go") === current) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });

  const adminBtn = document.getElementById("adminBtn");
  if (adminBtn) adminBtn.hidden = !signedIn;
}

/* ---------- render ---------- */
function render() {
  setI18nLang(state.lang);
  applyTheme();
  save();
  renderChrome();

  const host = document.getElementById("viewHost");
  const view = VIEWS[current] || VIEWS.home;
  const active = document.activeElement;
  const focusId = active && active.id ? active.id : null;
  const selection = active && typeof active.selectionStart === "number" ? active.selectionStart : null;

  host.innerHTML = view.html();
  view.bind(host);

  if (focusId) {
    const again = document.getElementById(focusId);
    if (again && again.focus) {
      again.focus();
      if (selection != null && again.setSelectionRange) {
        try { again.setSelectionRange(selection, selection); } catch (e) { /* not a text field */ }
      }
    }
  }
}

/* ---------- routing ---------- */
function navigate(view) {
  if (!VIEWS[view]) view = "home";
  if (!state.user.name) view = "auth";
  else if (state.user.status === "pending" && view !== "pending" && view !== "settings") view = "pending";
  current = view;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ---------- language picker ---------- */
function openLangSheet() {
  const grid = document.createElement("div");
  grid.className = "lang-grid";
  grid.innerHTML = LANGS.map((code) => `
    <button class="lang-btn" type="button" data-lang="${code}" aria-pressed="${code === state.lang}">
      <span>${langName(code)}</span>
      <svg class="ic ic-sm" aria-hidden="true"><use href="#i-check"></use></svg>
    </button>`).join("");
  openSheet({ title: t("languageLabel"), node: grid });
  grid.querySelectorAll("[data-lang]").forEach((b) => b.addEventListener("click", () => {
    state.lang = b.getAttribute("data-lang");
    closeSheet();
    refresh();
  }));
}

/* ---------- boot ---------- */
function boot() {
  load();
  if (!state.lang) {
    const nav = (navigator.language || "ar").slice(0, 2).toLowerCase();
    state.lang = LANGS.includes(nav) ? nav : "ar";
  }
  setI18nLang(state.lang);
  applyTheme();

  onRender(render);
  onNavigate(navigate);

  document.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => go(b.getAttribute("data-go"))));
  document.getElementById("themeBtn").addEventListener("click", () => {
    state.theme = resolvedTheme() === "dark" ? "light" : "dark";
    refresh();
  });
  document.getElementById("langBtn").addEventListener("click", openLangSheet);
  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  document.getElementById("scrim").addEventListener("click", (e) => { if (e.target.id === "scrim") closeSheet(); });
  document.getElementById("adminBtn").addEventListener("click", pendingView.openAdminPanel);

  const storyView = document.getElementById("storyView");
  storyView.addEventListener("click", (e) => {
    if (e.target.closest("#storyCloseBtn")) { feedView.closeStory(); return; }
    feedView.nextStory();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!storyView.hidden) feedView.closeStory();
    else if (sheetOpen()) closeSheet();
  });

  if (mqDark && mqDark.addEventListener) {
    mqDark.addEventListener("change", () => { if (state.theme === "system") applyTheme(); });
  }

  navigate(state.user.name ? (state.user.status === "active" ? "home" : "pending") : "auth");

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => { /* offline shell is optional */ });
  }
}

boot();
