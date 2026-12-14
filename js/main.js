/* Boot: theme, language, routing, app chrome. */
import { t, setLang as setI18nLang, applyI18n, LANGS, langName } from "./i18n.js";
import { state, load, save } from "./store.js";
import { backendOn, currentSession, myProfile, whoami, myVerification } from "./backend.js";
import { onRender, onNavigate, refresh, go, openSheet, closeSheet, sheetOpen } from "./ui.js";
import * as authView from "./views/auth.js";
import * as pendingView from "./views/pending.js";
import * as feedView from "./views/feed.js";
import * as messagesView from "./views/messages.js";
import * as assistantView from "./views/assistant.js";
import * as profileView from "./views/profile.js";
import * as settingsView from "./views/settings.js";
import * as adminView from "./views/admin.js";

const VIEWS = {
  auth: authView,
  pending: pendingView,
  home: feedView,
  messages: messagesView,
  assistant: assistantView,
  profile: profileView,
  settings: settingsView,
  admin: adminView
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
function applySeo() {
  const title = t("seoTitle");
  const desc = t("seoDesc");
  if (title) document.title = title;
  const meta = document.querySelector('meta[name="description"]');
  if (meta && desc) meta.setAttribute("content", desc);
  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle && title) ogTitle.setAttribute("content", title);
  const ogDesc = document.querySelector('meta[property="og:description"]');
  if (ogDesc && desc) ogDesc.setAttribute("content", desc);
  const ogLocale = document.querySelector('meta[property="og:locale"]');
  if (ogLocale) ogLocale.setAttribute("content", { ar: "ar_EG", en: "en_GB", fr: "fr_FR", es: "es_ES", tr: "tr_TR", hi: "hi_IN", id: "id_ID" }[state.lang] || "ar_EG");
}

function renderChrome() {
  const signedIn = Boolean(state.user.name);
  document.body.classList.toggle("guest", !signedIn);
  applyI18n(document);
  applySeo();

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
  else if (state.user.status === "pending" && view !== "pending" && view !== "settings" && view !== "admin") view = "pending";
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
async function syncSession() {
  if (!backendOn()) return;
  try {
    const session = await currentSession();
    if (!session) return;
    const profile = await myProfile(session);
    const meta = session.user.user_metadata || {};
    state.user.id = session.user.id;
    state.user.method = "google";
    state.user.name = (profile && profile.display_name) || meta.full_name || meta.name || (session.user.email || "").split("@")[0];
    state.user.handle = (profile && profile.handle) || "";
    state.user.status = (profile && profile.status) || "pending";
    state.privacy.accountType = (profile && profile.visibility) || "private";
    const ver = await myVerification(session);
    state.user.verifySubmitted = Boolean(ver);
    const who = await whoami();
    state.user.moderator = Boolean(who && who.moderator);
    save();
  } catch (e) {
    /* offline or signed out: keep the local session */
  }
}

async function boot() {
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
  document.getElementById("adminBtn").addEventListener("click", () => {
    if (!state.user.moderator) return;
    navigate("admin");
  });
  const adminBtn = document.getElementById("adminBtn");
  if (adminBtn) adminBtn.hidden = !state.user.moderator;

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

  await syncSession();
  navigate(state.user.name ? (state.user.status === "active" ? "home" : "pending") : "auth");

  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(() => { /* offline shell is optional */ });
  }
}

boot();
