/* One member's profile: counts, follow button, their posts, and the follow
 * requests waiting on this account when you are looking at yourself. */
import { t, intlLocale } from "../i18n.js";
import { esc, icon, initials, gradientFor, refresh, openSheet, toast, go } from "../ui.js";
import { state } from "../store.js";
import { membersOn, memberProfile, memberPosts, memberFollows, follow, unfollow, pendingRequests, respondRequest, blockMember, unblockMember, isBlockedByMe } from "../members.js";
import { openPost as openPostScreen } from "./post.js";

let targetId = null;
let profile = null;
let counts = { followers: 0, following: 0, posts: 0 };
let edge = null;
let blocked = false;
let posts = [];
let requests = [];
let loading = false;
let loaded = false;
let failure = "";

export function openMember(id) {
  if (!id) return;
  if (id !== targetId) {
    targetId = id;
    profile = null;
    posts = [];
    requests = [];
    edge = null;
    loaded = false;
    failure = "";
  }
}

export function currentMember() {
  return targetId;
}

function fmtCount(n) {
  try { return new Intl.NumberFormat(intlLocale(), { notation: "compact" }).format(n); }
  catch (e) { return String(n); }
}

function followButton() {
  if (!profile || targetId === state.user.id) return "";
  if (edge === "accepted") {
    return `<button class="btn btn-outline btn-sm" type="button" data-follow="remove">${esc(t("followingBtn"))}</button>`;
  }
  if (edge === "pending") {
    return `<button class="btn btn-outline btn-sm" type="button" data-follow="cancel">${esc(t("requestedBtn"))}</button>`;
  }
  return `<button class="btn btn-primary btn-sm" type="button" data-follow="add">${esc(t("followBtn"))}</button>`;
}

function blockButton() {
  if (!profile || targetId === state.user.id) return "";
  return blocked
    ? `<button class="btn btn-outline btn-sm" type="button" data-block="remove">${esc(t("unblockBtn"))}</button>`
    : `<button class="btn btn-ghost btn-sm" type="button" data-block="add">${esc(t("blockBtn"))}</button>`;
}

function requestsCard() {
  if (!requests.length) return "";
  return `<div class="card card-pad" style="margin-bottom:14px;">
      <div class="section-head" style="margin:0 0 8px;"><h2>${esc(t("followRequests"))}</h2></div>
      ${requests.map((r) => `<div class="req-row">
          <span class="avatar avatar-sm" style="background:${gradientFor(r.name)}">${esc(initials(r.name))}</span>
          <span class="thread-body">
            <span class="thread-name">${esc(r.name || t("msgSomeone"))}</span>
            ${r.handle ? `<span class="thread-handle" dir="ltr">@${esc(r.handle)}</span>` : ""}
          </span>
          <button class="btn btn-primary btn-sm" type="button" data-req="accept" data-id="${esc(r.id)}">${esc(t("acceptBtn"))}</button>
          <button class="btn btn-ghost btn-sm" type="button" data-req="reject" data-id="${esc(r.id)}">${esc(t("rejectBtn"))}</button>
        </div>`).join("")}
    </div>`;
}

function grid() {
  if (!posts.length) return `<div class="empty">${icon("spark")}<p>${esc(t("memberNoPosts"))}</p></div>`;
  return `<div class="ex-grid">${posts.map((p) => {
    const inner = p.media && p.media.src
      ? `<img src="${esc(p.media.src)}" alt="" loading="lazy" />`
      : `<span class="ex-text" dir="auto">${esc((p.text || "").slice(0, 90))}</span>`;
    return `<button class="ex-tile" type="button" data-memberpost="${esc(p.id)}">${inner}</button>`;
  }).join("")}</div>`;
}

export function html() {
  if (!membersOn()) return `<div class="empty">${icon("user")}<p>${esc(t("exploreOffline"))}</p></div>`;
  if (blocked && !profile) {
    return `<div class="card card-pad"><div class="empty">${icon("lock")}
        <p>${esc(t("blockedNote"))}</p>
        <button class="btn btn-outline btn-sm" type="button" data-block="remove">${esc(t("unblockBtn"))}</button>
      </div></div>`;
  }
  if (!profile) {
    return `<div class="card card-pad"><div class="empty">${icon("user")}
        <p>${esc(failure || (loading ? t("exploreLoading") : t("memberLoading")))}</p>
        <button class="btn btn-outline btn-sm" type="button" data-memberback>${esc(t("back"))}</button>
      </div></div>`;
  }
  const name = profile.display_name || "";
  const mine = targetId === state.user.id;
  return `<div class="member-head">
      <span class="avatar member-avatar" style="background:${gradientFor(name)}">${esc(initials(name))}</span>
      <div class="grow">
        <div class="member-name">${esc(name)}${mine ? ` <span class="pill pill-brand">${esc(t("youLabel"))}</span>` : ""}</div>
        ${profile.handle ? `<span class="thread-handle" dir="ltr">@${esc(profile.handle)}</span>` : ""}
        ${profile.visibility === "private" ? `<span class="pill">${icon("lock", "ic-sm")}${esc(t("privateAccount"))}</span>` : ""}
      </div>
      <button class="icon-btn" type="button" data-memberback aria-label="${esc(t("back"))}">${icon("x", "ic-sm")}</button>
    </div>
    <div class="member-stats">
      <span><strong>${esc(fmtCount(counts.posts))}</strong> ${esc(t("postsLabel"))}</span>
      <button type="button" data-follows="followers"><strong>${esc(fmtCount(counts.followers))}</strong> ${esc(t("followersLabel"))}</button>
      <button type="button" data-follows="following"><strong>${esc(fmtCount(counts.following))}</strong> ${esc(t("followingLabel"))}</button>
    </div>
    ${profile.bio ? `<p class="member-bio" dir="auto">${esc(profile.bio)}</p>` : ""}
    <div class="member-actions">${blocked ? "" : followButton()}${blockButton()}</div>
    ${blocked ? `<p class="tiny" style="margin:-8px 2px 14px;">${esc(t("blockedNote"))}</p>` : ""}
    ${failure ? `<p class="tiny" style="margin:6px 2px;">${esc(failure)}</p>` : ""}
    ${mine ? requestsCard() : ""}
    ${grid()}`;
}

async function load() {
  if (!targetId || loading) return;
  loading = true;
  const res = await memberProfile(targetId);
  if (res.error) {
    /* a blocked account cannot be read back, so check for a block before
       reporting the profile as unavailable */
    const isBlocked = await isBlockedByMe(targetId);
    if (isBlocked) { blocked = true; failure = ""; }
    else failure = t("memberUnavailable");
    loading = false;
    loaded = true;
    refresh();
    return;
  }
  profile = res.profile;
  counts = res.counts;
  edge = res.edge;
  blocked = targetId === state.user.id ? false : await isBlockedByMe(targetId);
  if (!blocked) {
    const postsRes = await memberPosts(targetId);
    if (!postsRes.error) posts = postsRes.posts;
  }
  if (targetId === state.user.id) {
    const req = await pendingRequests();
    if (!req.error) requests = req.requests;
  }
  failure = "";
  loading = false;
  loaded = true;
  refresh();
}

async function setFollow(action) {
  const autoAccept = profile && profile.visibility === "public";
  const res = action === "remove" || action === "cancel" ? await unfollow(targetId) : await follow(targetId, autoAccept);
  if (res.error) { toast(t("feedSyncFailed")); return; }
  toast(action === "remove" ? t("unfollowedToast") : action === "cancel" ? t("requestCancelled") : autoAccept ? t("followedToast") : t("requestSentToast"));
  loaded = false;
  load();
}

function showPeople(kind) {
  const wrap = document.createElement("div");
  wrap.innerHTML = `<div class="ex-skeleton"><div class="sk-row"><span class="skeleton sk-avatar"></span><span class="thread-body"><span class="skeleton sk-line w60"></span></span></div></div>`;
  openSheet({ title: kind === "followers" ? t("followersLabel") : t("followingLabel"), node: wrap });
  memberFollows(targetId, kind).then((res) => {
    if (res.error) { wrap.innerHTML = `<p class="tiny">${esc(t("feedSyncFailed"))}</p>`; return; }
    wrap.innerHTML = res.people.length
      ? res.people.map((p) => `<button class="ex-account" type="button" data-gomember="${esc(p.id)}">
          <span class="avatar" style="background:${gradientFor(p.display_name)}">${esc(initials(p.display_name))}</span>
          <span class="thread-body">
            <span class="thread-name">${esc(p.display_name || "")}</span>
            ${p.handle ? `<span class="thread-handle" dir="ltr">@${esc(p.handle)}</span>` : ""}
          </span>
        </button>`).join("")
      : `<p class="tiny">${esc(t("peopleEmpty"))}</p>`;
    wrap.querySelectorAll("[data-gomember]").forEach((b) => b.addEventListener("click", () => {
      openMember(b.getAttribute("data-gomember"));
      refresh();
    }));
  });
}

export function bind(root) {
  root.querySelector("[data-memberback]")?.addEventListener("click", () => go("home"));

  if (root.dataset.memberDelegated !== "1") {
    root.dataset.memberDelegated = "1";
    root.addEventListener("click", async (e) => {
      const followBtn = e.target.closest("[data-follow]");
      if (followBtn) { setFollow(followBtn.getAttribute("data-follow")); return; }

      const blockBtn = e.target.closest("[data-block]");
      if (blockBtn) {
        const adding = blockBtn.getAttribute("data-block") === "add";
        if (adding && !window.confirm(t("blockConfirm"))) return;
        const res = adding ? await blockMember(targetId) : await unblockMember(targetId);
        if (res.error) { toast(t("feedSyncFailed")); return; }
        toast(adding ? t("blockedToast") : t("unblockedToast"));
        blocked = adding;
        if (adding) { posts = []; refresh(); }   // keep the loaded profile, drop the grid
        else { loaded = false; load(); }
        return;
      }

      const peopleBtn = e.target.closest("[data-follows]");
      if (peopleBtn) { showPeople(peopleBtn.getAttribute("data-follows")); return; }

      const reqBtn = e.target.closest("[data-req]");
      if (reqBtn) {
        const accept = reqBtn.getAttribute("data-req") === "accept";
        const res = await respondRequest(reqBtn.getAttribute("data-id"), accept);
        if (res.error) { toast(t("feedSyncFailed")); return; }
        toast(accept ? t("requestAccepted") : t("requestRejected"));
        loaded = false;
        load();
        return;
      }

      const postBtn = e.target.closest("[data-memberpost]");
      if (postBtn) {
        openPostScreen(postBtn.getAttribute("data-memberpost"));
        go("post");
      }
    });
  }

  if (!loaded) load();
}
