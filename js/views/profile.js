/* Profile: Instagram-shaped header (avatar, stats, name, handle, bio, edit
 * profile), the posts grid, then the privacy switches and the feedback card. */
import { t, dirOf } from "../i18n.js";
import { esc, icon, initials, gradientFor, toast, openSheet, refresh, go } from "../ui.js";
import { state, myPostCount, setAccountType, setHideFollowing, addFeedback, save } from "../store.js";
import { setHandle, saveDisplayName, saveBio, backendOn } from "../backend.js";
import { markedPosts, loadFeed } from "../feed-data.js";
import { openPost } from "./post.js";
import { setShowLastSeen, showLastSeen } from "../last-seen.js";

let tab = "posts";
let marked = { saved: [], liked: [] };
let markedLoaded = false;
let markedLoading = false;
let feedTried = false;
let activityOn = true;
let activityLoaded = false;
let rating = 5;

function badge() {
  return state.user.status === "active"
    ? `<span class="badge-check" title="${esc(t("verifiedLabel"))}">${icon("check")}</span>`
    : "";
}

function tiles(posts, emptyIcon, emptyText) {
  if (!posts.length) {
    return `<div class="empty" style="padding:26px 10px;">${icon(emptyIcon)}<p>${esc(emptyText)}</p></div>`;
  }
  return `<div class="profile-grid">${posts.map((p) => p.media && p.media.src
    ? `<button class="grid-cell" type="button" data-open-post="${esc(p.id)}"><img src="${esc(p.media.src)}" alt="" loading="lazy" /></button>`
    : `<button class="grid-cell grid-text" type="button" data-open-post="${esc(p.id)}"><span dir="auto">${esc((p.text || "").slice(0, 120))}</span></button>`).join("")}</div>`;
}

async function loadMarked() {
  if (markedLoaded || markedLoading || !backendOn() || !state.user.id) return;
  markedLoading = true;
  const [saved, liked] = await Promise.all([markedPosts("saved"), markedPosts("liked")]);
  marked = { saved: saved.error ? [] : saved.posts, liked: liked.error ? [] : liked.posts };
  markedLoading = false;
  markedLoaded = true;
  refresh();
}

function myGrid() {
  const mine = state.posts.filter((p) => p.author === state.user.name);
  if (!mine.length) {
    return `<div class="empty" style="padding:26px 10px;">
        ${icon("image")}
        <p>${esc(t("profileNoPosts"))}</p>
        <button class="btn btn-primary btn-sm" type="button" data-go-home style="margin-top:10px;">${esc(t("profileFirstPost"))}</button>
      </div>`;
  }
  const cells = mine.map((p) => p.media && p.media.type === "image"
    ? `<button class="grid-cell" type="button" data-grid-post="${esc(p.id)}"><img src="${esc(p.media.src)}" alt="" loading="lazy" /></button>`
    : `<button class="grid-cell grid-text" type="button" data-grid-post="${esc(p.id)}"><span dir="${dirOf(p.lang)}">${esc((p.text || "").slice(0, 120))}</span></button>`).join("");
  return `<div class="profile-grid">${cells}</div>`;
}

export function html() {
  const name = state.user.name || "—";
  const isPrivate = state.privacy.accountType === "private";
  return `<div class="ig-profile">
      <div class="ig-profile-top">
        <div class="avatar ig-avatar" aria-hidden="true" style="background-image:${gradientFor(name)}">${esc(initials(name))}</div>
        <div class="ig-stats">
          <div class="ig-stat"><b>${myPostCount()}</b><span>${esc(t("publish"))}</span></div>
          <div class="ig-stat"><b id="followersCount">0</b><span>${esc(t("followers"))}</span></div>
          <div class="ig-stat" ${state.privacy.hideFollowing ? "hidden" : ""}><b id="followingCount">0</b><span>${esc(t("following"))}</span></div>
        </div>
      </div>
      <div class="ig-profile-info">
        <div class="ig-name">${esc(name)}${badge()}</div>
        <div class="ig-handle" id="profileHandle">${state.user.handle ? `<span dir="ltr">@${esc(state.user.handle)}</span>` : esc(t("handleMissing"))}</div>
        <p class="ig-bio" id="profileBio">${state.user.bio ? esc(state.user.bio) : `<span class="muted">${esc(t("bioEmpty"))}</span>`}</p>
        <div class="ig-badges">
          <span class="pill">${icon(isPrivate ? "lock" : "globe", "ic-sm")}${esc(t(isPrivate ? "privateLabel" : "publicLabel"))}</span>
        </div>
      </div>
      <div class="ig-profile-actions">
        <button class="btn btn-soft btn-block" type="button" id="editProfileBtn">${esc(t("editProfile"))}</button>
      </div>
    </div>

    <div class="tabs-row" role="tablist">
      ${[["posts", "tabsPosts"], ["saved", "tabsSaved"], ["liked", "tabsLikes"]].map(([key, label]) => `
        <button class="btn btn-sm ${tab === key ? "btn-soft" : "btn-outline"}" role="tab" data-tab="${key}" aria-selected="${tab === key}">${esc(t(label))}</button>`).join("")}
    </div>
    ${tab === "posts"
      ? tiles(state.posts.filter((p) => p.authorId ? p.authorId === state.user.id : p.author === state.user.name), "image", t("profileNoPosts"))
      : tiles(tab === "saved" ? marked.saved : marked.liked, tab === "saved" ? "bookmark" : "heart", tab === "saved" ? t("savedEmpty") : t("likedEmpty"))}

    <div class="card card-pad" style="margin-top:16px;">
      <div class="row-between" style="gap:14px;">
        <div class="grow">
          <div class="label strong">${esc(t("privateAccount"))}</div>
          <div class="hint" id="accountTypeHint">${esc(t(isPrivate ? "accountPrivateHint" : "accountPublicHint"))}</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="privateSwitch" ${isPrivate ? "checked" : ""} aria-label="${esc(t("privateAccount"))}" />
          <span class="switch-track"></span>
          <span class="sr-only">${esc(t("privateAccount"))}</span>
        </label>
      </div>
      <p class="tiny" style="margin-top:10px;display:flex;gap:7px;align-items:flex-start;">
        ${icon(isPrivate ? "lock" : "globe", "ic-sm")}<span>${esc(t(isPrivate ? "privateNote" : "publicNote"))}</span>
      </p>
      <hr class="hr" />
      <div class="row-between" style="gap:14px;">
        <div class="grow">
          <div class="label strong">${esc(t("activityStatus"))}</div>
          <div class="hint">${esc(t("activityStatusHint"))}</div>
        </div>
        <label class="switch">
          <input type="checkbox" id="activitySwitch" ${activityOn ? "checked" : ""} />
          <span class="switch-track"></span>
          <span class="sr-only">${esc(t("activityStatus"))}</span>
        </label>
      </div>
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

export function editProfile() {
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="field">
      <label for="editNameInput">${esc(t("nameLabel"))}</label>
      <input class="input" id="editNameInput" type="text" maxlength="40" value="${esc(state.user.name)}" />
    </div>
    <div class="field" style="margin-top:12px;">
      <label for="editHandleInput">${esc(t("handleLabel"))}</label>
      <div class="row" style="gap:6px;align-items:center;">
        <span class="muted">@</span>
        <input class="input" id="editHandleInput" type="text" maxlength="20" dir="ltr"
               value="${esc(state.user.handle || "")}" placeholder="${esc(t("handlePlaceholder"))}" />
      </div>
      <p class="tiny" id="handleHint">${esc(t("handleHint"))}</p>
    </div>
    <div class="field" style="margin-top:12px;">
      <label for="editBioInput">${esc(t("bioLabel"))}</label>
      <textarea class="textarea" id="editBioInput" rows="3" maxlength="150"
                placeholder="${esc(t("bioPlaceholder"))}">${esc(state.user.bio || "")}</textarea>
      <p class="tiny">${esc(t("bioHint"))}</p>
    </div>`;
  openSheet({
    title: t("editProfile"),
    node: wrap,
    actions: [
      { label: t("cancel"), cls: "btn-outline" },
      { label: t("save"), cls: "btn-primary", onClick: async () => {
        const name = (document.getElementById("editNameInput").value || "").trim();
        const handle = (document.getElementById("editHandleInput").value || "").trim().replace(/^@+/, "");
        const bio = (document.getElementById("editBioInput").value || "").trim();
        const hint = document.getElementById("handleHint");
        const setHint = (msg, bad) => {
          if (!hint) return;
          hint.textContent = msg;
          hint.style.color = bad ? "var(--danger)" : "var(--muted)";
        };

        if (!name) { setHint(t("errName"), true); return; }
        if (handle && !/^[A-Za-z0-9_\u0600-\u06FF]{3,20}$/.test(handle)) { setHint(t("handleShape"), true); return; }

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
          if (bio !== (state.user.bio || "")) {
            const res = await saveBio(bio);
            if (res.error) { setHint(res.error.message, true); return; }
          }
        } else if (handle) {
          state.user.handle = handle;
        }

        state.user.name = name;
        state.user.bio = bio;
        save();
        toast(t("toastSaved"));
        refresh();
      } }
    ]
  });
}

export function bind(root) {
  /* the posts tab reads the feed cache; make sure it is filled even if the
     member opens the profile before the home screen */
  if (!feedTried && !state.posts.length && backendOn() && state.user.id) {
    feedTried = true;
    loadFeed("forYou").then((res) => { if (!res.error && res.posts.length) { state.posts = res.posts; refresh(); } });
  }
  root.querySelector("#editProfileBtn").addEventListener("click", editProfile);
  const toHome = root.querySelector("[data-go-home]");
  if (toHome) toHome.addEventListener("click", () => go("home"));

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

  if (!activityLoaded && backendOn() && state.user.id) {
    activityLoaded = true;
    showLastSeen().then((on) => { activityOn = on; refresh(); });
  }

  root.querySelector("#activitySwitch")?.addEventListener("change", async (e) => {
    const next = e.target.checked;
    activityOn = next;
    const res = await setShowLastSeen(next);
    if (res.error) { activityOn = !next; toast(t("feedSyncFailed")); }
    refresh();
  });

  root.querySelector("#hideFollowingSwitch").addEventListener("change", (e) => {
    setHideFollowing(e.target.checked);
    refresh();
  });

  root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    tab = b.getAttribute("data-tab");
    if (tab !== "posts") loadMarked();
    refresh();
  }));

  root.querySelectorAll("[data-open-post]").forEach((b) => b.addEventListener("click", () => {
    openPost(b.getAttribute("data-open-post"));
    go("post");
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
