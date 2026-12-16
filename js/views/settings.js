/* Settings: language, theme, data controls, moderator panel, sign-out. */
import { t, LANGS, langName } from "../i18n.js";
import { esc, icon, toast, openSheet, refresh, go } from "../ui.js";
import { state, reset, signOut } from "../store.js";
import { APP_VERSION } from "../config.js";
import { signOutCurrent, backendOn } from "../backend.js";
import * as feedback from "../feedback.js";
import { blockedMembers, unblockMember } from "../members.js";

let blocked = [];
let blockedLoaded = false;

function blockedCard() {
  if (!backendOn() || !state.user.id) return "";
  const rows = blocked.length
    ? blocked.map((p) => `<div class="set-row">
        <div class="grow">
          <div class="label strong">${esc(p.name || t("msgSomeone"))}</div>
          ${p.handle ? `<div class="hint" dir="ltr">@${esc(p.handle)}</div>` : ""}
        </div>
        <button class="btn btn-sm btn-outline" type="button" data-unblock="${esc(p.id)}">${esc(t("unblockBtn"))}</button>
      </div>`).join("")
    : `<p class="tiny" style="padding:4px 2px 10px;">${esc(blockedLoaded ? t("blockedEmpty") : t("exploreLoading"))}</p>`;
  return `<div class="card card-pad" style="margin-top:14px;">
      <div class="field-label">${esc(t("blockedTitle"))}</div>
      ${rows}
    </div>`;
}

export function html() {
  return `<div class="section-head"><h2>${esc(t("settingsTitle"))}</h2></div>

    <div class="card card-pad">
      <div class="field-label">${esc(t("languageLabel"))}</div>
      <div class="lang-grid" style="margin-top:8px;">
        ${LANGS.map((code) => `<button class="lang-btn" type="button" data-setlang="${code}" aria-pressed="${code === state.lang}">
          <span>${esc(langName(code))}</span>${icon("check", "ic-sm")}</button>`).join("")}
      </div>
    </div>

    <div class="card card-pad" style="margin-top:14px;">
      <div class="field-label">${esc(t("themeLabel"))}</div>
      <div class="segmented" style="margin-top:8px;" role="group">
        ${[["light", "themeLight"], ["dark", "themeDark"], ["system", "themeSystem"]].map(([mode, label]) => `
          <button data-theme-set="${mode}" aria-pressed="${state.theme === mode}">${esc(t(label))}</button>`).join("")}
      </div>
    </div>

    <div class="card card-pad" style="margin-top:14px;">
      <div class="field-label">${esc(t("accentLabel"))}</div>
      <div class="accent-row" role="group" aria-label="${esc(t("accentLabel"))}">
        ${[["rose", "accentRose"], ["plum", "accentPlum"], ["teal", "accentTeal"], ["amber", "accentAmber"]].map(([key, label]) => `
          <button class="accent-dot" data-accent-set="${key}" aria-pressed="${(state.accent || "rose") === key}" aria-label="${esc(t(label))}" title="${esc(t(label))}"></button>`).join("")}
      </div>
    </div>

    <div class="card card-pad" style="margin-top:14px;">
      <div class="field-label">${esc(t("dataLabel"))}</div>
      <div class="set-row">
        <div class="grow">
          <div class="label strong">${esc(t("resetData"))}</div>
          <div class="hint">${esc(t("demoNote"))}</div>
        </div>
        <button class="btn btn-sm btn-danger" id="resetBtn" type="button">${esc(t("delete"))}</button>
      </div>
    </div>

    ${blockedCard()}

    ${feedback.cardHtml()}

    ${state.user.moderator ? `<div class="card card-pad" style="margin-top:14px;">
      <div class="set-row">
        <div class="grow">
          <div class="label strong">${esc(t("adminAccess"))}</div>
        </div>
        <button class="btn btn-sm btn-outline" id="adminOpenBtn" type="button">${esc(t("openAdmin"))}</button>
      </div>
      <p class="tiny" style="padding-bottom:10px;">${esc(t("adminNote"))}</p>
    </div>` : ""}
    <div class="card card-pad" style="margin-top:14px;">
      <div class="set-row">
        <div class="grow">
          <div class="label strong">${esc(t("aboutLabel"))}</div>
          <div class="hint">${esc(t("versionLabel"))} ${esc(APP_VERSION)}</div>
        </div>
        <button class="btn btn-sm btn-outline" id="logoutBtn" type="button">${esc(t("logout"))}</button>
      </div>
    </div>`;
}

export function bind(root) {
  if (!blockedLoaded && backendOn() && state.user.id) {
    blockedMembers().then((res) => {
      blocked = res.error ? [] : res.people;
      blockedLoaded = true;
      refresh();
    });
  }
  root.querySelectorAll("[data-unblock]").forEach((b) => b.addEventListener("click", async () => {
    const id = b.getAttribute("data-unblock");
    const res = await unblockMember(id);
    if (res.error) { toast(t("feedSyncFailed")); return; }
    blocked = blocked.filter((p) => p.id !== id);
    toast(t("unblockedToast"));
    refresh();
  }));
  root.querySelectorAll("[data-setlang]").forEach((b) => b.addEventListener("click", () => {
    state.lang = b.getAttribute("data-setlang");
    refresh();
  }));
  root.querySelectorAll("[data-accent-set]").forEach((b) => b.addEventListener("click", () => {
    state.accent = b.getAttribute("data-accent-set");
    refresh();
  }));
  root.querySelectorAll("[data-theme-set]").forEach((b) => b.addEventListener("click", () => {
    state.theme = b.getAttribute("data-theme-set");
    refresh();
  }));
  feedback.bind(root);
  const adminOpen = root.querySelector("#adminOpenBtn");
  if (adminOpen) adminOpen.addEventListener("click", () => go("admin"));
  root.querySelector("#resetBtn").addEventListener("click", () => {
    openSheet({
      title: t("resetData"),
      html: `<p class="muted">${esc(t("resetConfirm"))}</p>`,
      actions: [
        { label: t("cancel"), cls: "btn-outline" },
        { label: t("delete"), cls: "btn-danger", onClick: () => { reset(); go("auth"); toast(t("resetDone")); } }
      ]
    });
  });
  root.querySelector("#logoutBtn").addEventListener("click", () => {
    openSheet({
      title: t("logout"),
      html: `<p class="muted">${esc(t("logoutConfirm"))}</p>`,
      actions: [
        { label: t("cancel"), cls: "btn-outline" },
        { label: t("logout"), cls: "btn-primary", onClick: async () => { if (!backendOn() || await signOutCurrent()) { signOut(); go("auth"); } else toast(t("adminLoginFailed")); } }
      ]
    });
  });
}
