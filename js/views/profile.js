/* Profile: identity, the privacy switches, saved/reposted/liked lists, weekly check-in. */
import { t, dirOf } from "../i18n.js";
import { esc, icon, initials, gradientFor, toast, openSheet, refresh } from "../ui.js";
import { state, myPostCount, setAccountType, setHideFollowing, addFeedback } from "../store.js";
import { setHandle, saveDisplayName, backendOn } from "../backend.js";

let tab = "reposts";
let rating = 5;

function badge() {
  return state.user.status === "active"
    ? `<span class="badge-check" title="${esc(t("verifiedLabel"))}">${icon("check")}</span>`
    : "";
}

function list() {
  const posts = state.posts.filter((p) => (tab === "saved" ? p.saved : tab === "likes" ? p.liked : p.reposted));
  if (!posts.length) return `<div class="empty"><p>${esc(t("profileEmpty"))}</p></div>`;
  return posts.map((p) => `<div class="mini-post"><strong>${esc(p.author)}</strong>
      <p dir="${dirOf(p.lang)}">${esc(p.text || "—")}</p></div>`).join("");
}

function myGrid() {
  const mine = state.posts.filter((p) => p.author === state.user.name);
  if (!mine.length) return "";
  const cells = mine.map((p) => p.media && p.media.type === "image"
    ? `<button class="grid-cell" type="button" data-grid-post="${esc(p.id)}"><img src="${esc(p.media.src)}" alt="" loading="lazy" /></button>`
    : `<button class="grid-cell grid-text" type="button" data-grid-post="${esc(p.id)}"><span dir="${dirOf(p.lang)}">${esc((p.text || "").slice(0, 120))}</span></button>`).join("");
  return `<div class="profile-grid-wrap">
      <div class="grid-head">${icon("image", "ic-sm")}<span>${esc(t("yourPosts"))}</span></div>
      <div class="profile-grid">${cells}</div>
    </div>`;
}

export function html() {
  const name = state.user.name || "—";
  const isPrivate = state.privacy.accountType === "private";
  return `<div class="card profile-card">
      <div class="profile-top">
        <div class="avatar profile-avatar" aria-hidden="true" style="background-image:${gradientFor(name)}">${esc(initials(name))}</div>
        <div class="grow">
          <h2 class="profile-name">${esc(name)}${badge()}</h2>
          <span class="tiny" id="profileHandle">${state.user.handle ? `<span dir="ltr" style="unicode-bidi:isolate">@${esc(state.user.handle)}</span>` : esc(t("handleMissing"))}</span>
          <span class="tiny"> · ${esc(t(isPrivate ? "privateLabel" : "publicLabel"))} · ${esc(t("verifiedLabel"))}</span>
        </div>
        <button class="icon-btn" id="editNameBtn" type="button" aria-label="${esc(t("editName"))}">${icon("pencil", "ic-sm")}</button>
      </div>
      <div class="stats">
        <div class="stat"><b id="followersCount">0</b><span>${esc(t("followers"))}</span></div>
        <div class="stat" ${state.privacy.hideFollowing ? "hidden" : ""}><b id="followingCount">0</b><span>${esc(t("following"))}</span></div>
        <div class="stat"><b>${myPostCount()}</b><span>${esc(t("publish"))}</span></div>
      </div>
    </div>

    ${myGrid()}

    <div class="card card-pad" style="margin-top:14px;">
      <div class="row-between" style="gap:14px;">
        <div class="grow">
          <div class="label strong">${esc(t("accountType"))}</div>
          <div class="hint">${esc(t(isPrivate ? "privateLabel" : "publicLabel"))}</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="privateSwitch" ${isPrivate ? "checked" : ""} />
          <span class="switch-track"></span>
          <span class="sr-only">${esc(t("accountType"))}</span>
        </label>
      </div>
      <p class="tiny" style="margin-top:10px;display:flex;gap:7px;align-items:flex-start;">
        ${icon("lock", "ic-sm")}<span>${esc(t("privateNote"))}</span>
      </p>
      <hr class="hr" />
      <div class="row-between" style="gap:14px;">
        <div class="grow">
          <div class="label strong">${esc(t("hideFollowing"))}</div>
          <div class="hint">${esc(t("hideFollowingHint"))}</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="hideFollowingSwitch" ${state.privacy.hideFollowing ? "checked" : ""} />
          <span class="switch-track"></span>
          <span class="sr-only">${esc(t("hideFollowing"))}</span>
        </label>
      </div>
    </div>

    <div class="tabs-row" role="tablist">
      ${[["reposts", "tabsReposts"], ["saved", "tabsSaved"], ["likes", "tabsLikes"]].map(([key, label]) => `
        <button class="btn btn-sm ${tab === key ? "btn-soft" : "btn-outline"}" role="tab" data-tab="${key}" aria-selected="${tab === key}">${esc(t(label))}</button>`).join("")}
    </div>
    <div id="profileList">${list()}</div>

    <div class="card card-pad" style="margin-top:16px;">
      <h3 style="font-size:15px;">${esc(t("fbTitle"))}</h3>
      <p class="tiny" style="margin-top:4px;">${esc(t("fbBody"))}</p>
      <div class="rating" style="margin-top:12px;">
        ${[1, 2, 3, 4, 5].map((n) => `<button class="rate-btn" type="button" data-rate="${n}" aria-pressed="${n === rating}">${esc(t("fbRate" + n))}</button>`).join("")}
      </div>
      <textarea class="textarea" id="feedbackText" rows="2" style="margin-top:10px;" placeholder="${esc(t("fbPlaceholder"))}"></textarea>
      <button class="btn btn-primary btn-block" id="feedbackSend" type="button" style="margin-top:10px;">${esc(t("fbSend"))}</button>
    </div>`;
}

function editIdentity() {
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="field">
      <label for="editNameInput">${esc(t("nameLabel"))}</label>
      <input class="input" id="editNameInput" type="text" maxlength="40" value="${esc(state.user.name)}" />
      <p class="tiny">${esc(t("nameHint"))}</p>
    </div>
    <div class="field" style="margin-top:12px;">
      <label for="editHandleInput">${esc(t("handleLabel"))}</label>
      <div class="row" style="gap:6px;align-items:center;">
        <span class="muted">@</span>
        <input class="input" id="editHandleInput" type="text" maxlength="20" dir="ltr"
               value="${esc(state.user.handle || "")}" placeholder="${esc(t("handlePlaceholder"))}" />
      </div>
      <p class="tiny" id="handleHint">${esc(t("handleHint"))}</p>
    </div>`;
  openSheet({
    title: t("editIdentity"),
    node: wrap,
    actions: [
      { label: t("cancel"), cls: "btn-outline" },
      { label: t("save"), cls: "btn-primary", onClick: async () => {
        const name = (document.getElementById("editNameInput").value || "").trim();
        const handle = (document.getElementById("editHandleInput").value || "").trim().replace(/^@+/, "");
        const hint = document.getElementById("handleHint");
        const setHint = (msg, bad) => {
          if (!hint) return;
          hint.textContent = msg;
          hint.style.color = bad ? "var(--danger)" : "var(--muted)";
        };

        if (!name) { setHint(t("errName"), true); return; }

        if (handle && !/^[A-Za-z0-9_\u0600-\u06FF]{3,20}$/.test(handle)) {
          setHint(t("handleShape"), true);
          return;
        }

        if (backendOn()) {
          if (name !== state.user.name) {
            const res = await saveDisplayName(name);
            if (res.error) { setHint(res.error.message, true); return; }
          }
          if (handle && handle !== state.user.handle) {
            const res = await setHandle(handle);
            if (res.error) {
              const msg = String(res.error.message || "");
              setHint(msg.includes("handle_taken") || msg.includes("profiles_handle_unique") || msg.includes("duplicate key")
                ? t("handleTaken")
                : msg.includes("handle_shape") ? t("handleShape") : msg, true);
              return;
            }
            state.user.handle = res.handle || handle;
          }
        } else if (handle) {
          state.user.handle = handle;
        }

        state.user.name = name;
        toast(t("toastSaved"));
        refresh();
      } }
    ]
  });
}

export function bind(root) {
  root.querySelector("#editNameBtn").addEventListener("click", editIdentity);

  root.querySelector("#privateSwitch").addEventListener("change", (e) => {
    const goingPublic = !e.target.checked;
    if (!goingPublic) { setAccountType("private"); refresh(); return; }
    e.target.checked = true; // hold the switch until the owner confirms
    openSheet({
      title: t("audPublic"),
      html: `<p class="muted">${esc(t("toPublicConfirm"))}</p>`,
      actions: [
        { label: t("cancel"), cls: "btn-outline", onClick: () => refresh() },
        { label: t("done"), cls: "btn-primary", onClick: () => { setAccountType("public"); refresh(); } }
      ]
    });
  });

  root.querySelector("#hideFollowingSwitch").addEventListener("change", (e) => {
    setHideFollowing(e.target.checked);
    refresh();
  });

  root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    tab = b.getAttribute("data-tab");
    refresh();
  }));

  root.querySelectorAll("[data-rate]").forEach((b) => b.addEventListener("click", () => {
    rating = Number(b.getAttribute("data-rate"));
    refresh();
  }));

  root.querySelector("#feedbackSend").addEventListener("click", () => {
    const field = root.querySelector("#feedbackText");
    const text = (field.value || "").trim();
    if (!text) { field.focus(); return; }
    addFeedback(rating, text);
    field.value = "";
    toast(t("fbSaved"));
  });
}
