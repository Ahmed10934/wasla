/* Home: stories, composer with an explicit audience, and the post list. */
import { t, dirOf, intlLocale } from "../i18n.js";
import { esc, icon, uid, initials, gradientFor, toast, openSheet, refresh, go } from "../ui.js";
import {
  state, AUDIENCES, AUD_KEY, visiblePosts, addPost, addStory, markStorySeen,
  togglePostFlag, addComment, deletePost, save
} from "../store.js";
import { CONFIG } from "../config.js";
import { openMember } from "./member.js";
import { openPost as openPostScreen } from "./post.js";
import { feedOn, loadFeed, createPost, removePost, addComment as addCommentDb, setLike, setSave, setRepost, watchFeed } from "../feed-data.js";

let draft = "";
let pendingMedia = null;   // { type, src, name }
let storyIndex = 0;
let storyTimer = null;
const STORY_MS = 5000;

/* ---------- server-backed feed ----------
 * When the member is signed in, posts and their comments/likes/saves/reposts
 * come from Supabase instead of this device. Realtime makes the list update as
 * soon as somebody else writes; the timer is the fallback when it drops. */
let feedLoading = false;
let feedLoaded = false;
let feedTimer = null;
let feedUnwatch = null;
let feedLive = false;
let lastFeedKey = "";
let followingNobody = false;
let feedTab = "forYou";
const extraPosts = new Map();

export function rememberPost(post) {
  if (post && post.id) extraPosts.set(post.id, post);
}

function findPost(id) {
  return state.posts.find((p) => p.id === id) || extraPosts.get(id) || null;
}

function dbOn() { return feedOn() && Boolean(state.user.id); }

function feedKey(posts) {
  return posts.map((p) => [p.id, p.likes, p.liked ? 1 : 0, p.saved ? 1 : 0, p.reposted ? 1 : 0,
    p.comments.length, p.comments.length ? p.comments[p.comments.length - 1].id : ""].join(":")).join("|");
}

async function syncFeed() {
  if (!dbOn() || feedLoading) return;
  feedLoading = true;
  try {
    const res = await loadFeed(feedTab);
    if (res.error) {
      if (!state.posts.length) toast(t("feedSyncFailed"));
    } else {
      followingNobody = res.empty === "following";
      const key = feedKey(res.posts) + (followingNobody ? "|none" : "");
      if (key !== lastFeedKey) { lastFeedKey = key; state.posts = res.posts; save(); refresh(); }
    }
  } catch (e) { /* keep what is on screen */ }
  feedLoading = false;
  feedLoaded = true;
}

function ensureFeed() {
  if (!dbOn()) return;
  if (!feedLoaded) syncFeed();
  if (!feedUnwatch) feedUnwatch = watchFeed(() => syncFeed(), (status) => { feedLive = status === "SUBSCRIBED"; });
  if (feedTimer) return;
  feedTimer = setInterval(() => {
    if (!document.getElementById("posts")) {
      if (feedUnwatch) { feedUnwatch(); feedUnwatch = null; feedLive = false; }
      clearInterval(feedTimer); feedTimer = null; feedLoaded = false; return;
    }
    if (document.visibilityState && document.visibilityState !== "visible") return;
    syncFeed();
  }, feedLive ? 20000 : 5000);
}

async function setFlag(post, flag) {
  if (!dbOn()) { togglePostFlag(post.id, flag); refresh(); return; }
  const next = !post[flag];
  post[flag] = next;
  if (flag === "liked") post.likes += next ? 1 : -1;
  refresh();
  const fn = flag === "liked" ? setLike : flag === "saved" ? setSave : setRepost;
  const res = await fn(post.id, next);
  if (res && res.error) toast(t("feedSyncFailed"));
  lastFeedKey = "";
  syncFeed();
}

async function submitComment(post, text) {
  const body = String(text || "").trim();
  if (!body) return;
  if (!dbOn()) { addComment(post.id, body); refresh(); return; }
  const res = await addCommentDb(post.id, body);
  if (res && res.error) { toast(t("feedSyncFailed")); return; }
  lastFeedKey = "";
  await syncFeed();
}

function fmtTime(ts) {
  try {
    return new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" }).format(new Date(ts));
  } catch (e) { return ""; }
}

/* ---------- stories ---------- */
function storiesStrip() {
  const mine = `<button class="story" type="button" data-story="new">
      <span class="story-ring is-you"><span class="story-inner"><span class="story-add">${icon("plus")}</span></span></span>
      <span class="story-name">${esc(t("yourStory"))}</span>
    </button>`;
  const items = state.stories.map((s, i) => `
    <button class="story" type="button" data-story="${i}">
      <span class="story-ring ${state.seen.includes(s.id) ? "is-seen" : ""}"><span class="story-inner">
        <span class="avatar" style="background:${gradientFor(s.author)}">${esc(initials(s.author))}</span>
      </span></span>
      <span class="story-name">${esc(s.author)}</span>
    </button>`).join("");
  return `<div class="stories">${mine}${items}</div>`;
}

/* ---------- composer ---------- */
function composer() {
  const media = pendingMedia
    ? `<div class="media-preview">${pendingMedia.type === "image"
        ? `<img src="${esc(pendingMedia.src)}" alt="" />`
        : `<video src="${esc(pendingMedia.src)}" controls playsinline></video>`}
        <button class="media-remove" type="button" id="removeMedia" aria-label="${esc(t("removeMedia"))}">${icon("x", "ic-sm")}</button></div>`
    : "";
  const options = AUDIENCES.map((a) => `<option value="${a}">${esc(t(AUD_KEY[a]))}</option>`).join("");
  return `<div class="ig-composer">
    <div class="avatar avatar-sm" style="background:${gradientFor(state.user.name)}">${esc(initials(state.user.name))}</div>
    <textarea id="composerInput" rows="1" maxlength="900" placeholder="${esc(t("composerPlaceholder"))}">${esc(draft)}</textarea>
    <button class="icon-btn" id="pickImage" type="button" aria-label="${esc(t("addPhoto"))}">${icon("image", "ic-sm")}</button>
    <button class="btn btn-primary btn-sm" id="publishBtn" type="button">${esc(t("publish"))}</button>
  </div>
  ${media}
  <div class="ig-composer-extra">
    <select class="select select-sm" id="audienceSelect" aria-label="${esc(t("audienceLabel"))}">${options}</select>
    <button class="attach-btn" id="pickCamera" type="button">${icon("camera", "ic-sm")}<span>${esc(t("takePhoto"))}</span></button>
    <span class="tiny grow">${esc(dbOn() ? t("mediaCloudNote") : t("mediaLocalNote"))}</span>
  </div>
  <input type="file" id="fileInput" accept="image/*,video/*" hidden />
  <input type="file" id="cameraInput" accept="image/*" capture="user" hidden />`;
}

/* ---------- posts ---------- */
export function postCard(post) {
  const audience = post.audience || "followers";
  const audPill = `<span class="pill ${audience === "public" ? "pill-accent" : ""}">${audience === "public" ? "" : icon("lock", "")}${esc(t(AUD_KEY[audience]))}</span>`;
  const media = post.media
    ? `<div class="post-media">${post.media.type === "video"
        ? `<video src="${esc(post.media.src)}" controls playsinline></video>`
        : `<img src="${esc(post.media.src)}" alt="" loading="lazy" />`}</div>`
    : "";
  const comments = post.comments.map((c) => `
    <div class="comment">
      <span class="avatar avatar-sm" style="background:${gradientFor(c.author)};--sz:26px;font-size:10px;">${esc(initials(c.author))}</span>
      <div class="comment-bubble"><strong>${esc(c.author)}</strong><span dir="auto">${esc(c.text)}</span></div>
    </div>`).join("");
  const mine = post.authorId ? post.authorId === state.user.id : post.author === state.user.name;
  const shown = post.comments.slice(0, 2);
  const hiddenCount = post.comments.length - shown.length;
  return `<article class="ig-post" data-post="${esc(post.id)}">
    <div class="post-head">
      <span class="story-ring is-small"><span class="story-inner"><span class="avatar" style="background:${gradientFor(post.author)}">${esc(initials(post.author))}</span></span></span>
      <div class="grow">
        <div class="post-author" data-author="${esc(post.authorId || "")}">${esc(post.author)}${mine ? ` <span class="pill pill-brand">${esc(t("youLabel"))}</span>` : ""}</div>
        <div class="post-meta"><span>${esc(fmtTime(post.at))}</span><span>·</span>${audPill}</div>
      </div>
      ${mine ? `<button class="icon-btn" data-act="delete" aria-label="${esc(t("deletePost"))}">${icon("trash", "ic-sm")}</button>` : ""}
    </div>
    ${media}
    <div class="post-actions">
      <button class="act like ${post.liked ? "is-on" : ""}" data-act="like" aria-pressed="${post.liked}" aria-label="${esc(t("like"))}">
        ${icon("heart")}
      </button>
      <button class="act" data-act="comment" aria-label="${esc(t("comment"))}">${icon("comment")}</button>
      <button class="act ${post.reposted ? "is-on" : ""}" data-act="repost" aria-pressed="${post.reposted}" aria-label="${esc(t("repost"))}">${icon("repeat")}</button>
      <button class="act act-menu" data-act="share" aria-label="${esc(t("share"))}">${icon("share")}</button>
      <span class="grow"></span>
      <button class="act save ${post.saved ? "is-on" : ""}" data-act="save" aria-pressed="${post.saved}" aria-label="${esc(t("savePost"))}">${icon("bookmark")}</button>
    </div>
    ${(post.likes || post.reposts) ? `<div class="post-likes">${[
      post.likes ? `${esc(String(post.likes))} ${esc(t("like"))}` : "",
      post.reposts ? `${esc(String(post.reposts))} ${esc(t("repost"))}` : ""
    ].filter(Boolean).join(" · ")}</div>` : ""}
    ${post.text ? `<p class="post-caption"><strong>${esc(post.author)}</strong> <span dir="${dirOf(post.lang)}">${esc(post.text)}</span></p>` : ""}
    ${hiddenCount > 0 ? `<button class="post-more" type="button" data-act="comment">${esc(t("viewAllComments"))} (${post.comments.length})</button>` : ""}
    <div class="comments">
      ${shown.map((c) => `
        <div class="comment">
          <span class="avatar avatar-sm" style="background:${gradientFor(c.author)};--sz:24px;font-size:10px;">${esc(initials(c.author))}</span>
          <div class="comment-bubble"><strong>${esc(c.author)}</strong><span dir="auto">${esc(c.text)}</span></div>
        </div>`).join("")}
      <form class="comment-form" data-comment-form>
        <input class="input input-sm" type="text" maxlength="240" placeholder="${esc(t("addComment"))}" aria-label="${esc(t("addComment"))}" />
        <button class="btn btn-sm btn-ghost" type="submit">${esc(t("send"))}</button>
      </form>
    </div>
  </article>`;
}

export function html() {
  const posts = dbOn() ? state.posts : visiblePosts();
  const list = posts.length
    ? posts.map(postCard).join("")
    : `<div class="empty">${icon("spark")}<p>${esc(feedTab === "following" ? (followingNobody ? t("feedFollowingEmpty") : t("feedFollowingNoPosts")) : t("feedEmpty"))}</p></div>`;
  return `<div class="ig-topbar">
      <span class="ig-brand">${esc(t("brandName"))}</span>
      <span class="grow"></span>
      <button class="icon-btn" type="button" id="openPeople" aria-label="${esc(t("friendsTitle"))}">${icon("users", "ic-sm")}</button>
    </div>
    ${storiesStrip()}
    <div class="feed-tabs" role="tablist">
      <button class="feed-tab ${feedTab === "following" ? "is-on" : ""}" type="button" role="tab" data-feedtab="following" aria-selected="${feedTab === "following"}">${esc(t("feedTabFollowing"))}</button>
      <button class="feed-tab ${feedTab === "forYou" ? "is-on" : ""}" type="button" role="tab" data-feedtab="forYou" aria-selected="${feedTab === "forYou"}">${esc(t("feedTabForYou"))}</button>
    </div>
    ${composer()}
    <div id="posts">${list}</div>`;
}

/* ---------- media ---------- */
/* Downscale to at most 1080px on the long edge and encode as WebP, stepping the
 * quality down until the result is under the target size. This is what keeps the
 * storage bucket usable: a 4 MB phone photo becomes roughly 150-250 KB. */
const IMAGE_MAX_EDGE = 1080;
const IMAGE_TARGET_BYTES = 260 * 1024;

function encodeCanvas(canvas, quality) {
  const webp = canvas.toDataURL("image/webp", quality);
  if (webp.startsWith("data:image/webp")) return webp;
  return canvas.toDataURL("image/jpeg", quality);   // older engines without WebP
}

function compressImage(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, IMAGE_MAX_EDGE / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        let out = null;
        for (const quality of [0.72, 0.6, 0.5, 0.42]) {
          try { out = encodeCanvas(canvas, quality); } catch (e) { out = null; }
          if (!out) break;
          if (out.length * 0.75 <= IMAGE_TARGET_BYTES) break;
        }
        resolve(out || reader.result);
      };
      img.onerror = () => resolve(reader.result);
      img.src = reader.result;
    };
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

async function handleFile(file) {
  if (!file) return;
  if (!/^image\//.test(file.type) && !/^video\//.test(file.type)) { toast(t("mediaTypeError")); return; }
  if (file.size > CONFIG.maxUploadBytes) { toast(t("mediaTooLarge")); return; }
  if (file.type.startsWith("image/")) {
    const src = await compressImage(file);
    if (!src) { toast(t("mediaTypeError")); return; }
    pendingMedia = { type: "image", src, name: file.name };
  } else {
    pendingMedia = { type: "video", src: URL.createObjectURL(file), name: file.name };
  }
  refresh();
}

async function publish() {
  const text = (document.getElementById("composerInput").value || "").trim();
  if (!text && !pendingMedia) { document.getElementById("composerInput").focus(); return; }
  const audience = document.getElementById("audienceSelect").value;
  const media = pendingMedia ? { type: pendingMedia.type, src: pendingMedia.src } : null;
  if (dbOn()) {
    const res = await createPost({ text, media, audience });
    if (res && res.error) { toast(t("feedSyncFailed")); return; }
    draft = "";
    pendingMedia = null;
    toast(t("toastPublished"));
    lastFeedKey = "";
    await syncFeed();
    refresh();
    return;
  }
  addPost({ text, media, audience });
  draft = "";
  pendingMedia = null;
  toast(t("toastPublished"));
  refresh();
}

/* ---------- story overlay ---------- */
export function openStory(index) {
  storyIndex = index;
  paintStory();
  armStoryTimer();
  document.getElementById("storyView").hidden = false;
  const s = state.stories[storyIndex];
  if (s) markStorySeen(s.id);
}

export function paintStory() {
  const s = state.stories[storyIndex];
  if (!s) { closeStory(); return; }
  const card = document.getElementById("storyCard");
  card.style.background = `linear-gradient(160deg, ${s.grad[0]}, ${s.grad[1]})`;
  document.getElementById("storyBars").innerHTML = state.stories
    .map((_, i) => `<span class="story-bar ${i < storyIndex ? "is-full" : ""} ${i === storyIndex ? "is-active" : ""}"><span></span></span>`).join("");
  const av = document.getElementById("storyAvatar");
  av.textContent = initials(s.author);
  av.style.background = "rgba(255,255,255,.22)";
  document.getElementById("storyAuthor").textContent = s.author;
  document.getElementById("storyWhen").textContent = t("storyDemo");
  const textEl = document.getElementById("storyText");
  textEl.textContent = s.text;
  textEl.setAttribute("dir", dirOf(s.lang));
}

function armStoryTimer() {
  clearTimeout(storyTimer);
  storyTimer = setTimeout(() => {
    if (storyIndex + 1 < state.stories.length) { storyIndex += 1; paintStory(); armStoryTimer(); }
    else closeStory();
  }, STORY_MS);
}

export function nextStory() {
  if (storyIndex + 1 < state.stories.length) { storyIndex += 1; paintStory(); }
  else closeStory();
}

export function closeStory() {
  clearTimeout(storyTimer);
  storyTimer = null;
  document.getElementById("storyView").hidden = true;
  refresh();
}

function newStory() {
  const box = document.createElement("div");
  box.innerHTML = `<div class="field"><label for="storyInput">${esc(t("storyPlaceholder"))}</label>
    <textarea class="textarea" id="storyInput" rows="3" maxlength="180" placeholder="${esc(t("storyPlaceholder"))}"></textarea></div>`;
  openSheet({
    title: t("storyNew"),
    node: box,
    actions: [
      { label: t("cancel"), cls: "btn-outline" },
      { label: t("storyPublish"), cls: "btn-primary", onClick: () => {
        const val = (document.getElementById("storyInput").value || "").trim();
        if (!val) return;
        addStory(val);
        toast(t("storyPublished"));
        refresh();
      } }
    ]
  });
}

/* ---------- share / delete ---------- */
function shareSheet(post) {
  const wrap = document.createElement("div");
  wrap.innerHTML = `<div class="stack">
      <button class="btn btn-outline btn-block" type="button" data-share="chat">${icon("msg", "ic-sm")}${esc(t("shareToChat"))}</button>
      <button class="btn btn-outline btn-block" type="button" data-share="profile">${icon("repeat", "ic-sm")}${esc(t("shareToProfile"))}</button>
      <button class="btn btn-outline btn-block" type="button" data-share="copy">${icon("share", "ic-sm")}${esc(t("copy"))}</button>
    </div>`;
  openSheet({ title: t("share"), node: wrap });
  wrap.querySelectorAll("[data-share]").forEach((b) => b.addEventListener("click", () => {
    const kind = b.getAttribute("data-share");
    if (kind === "chat") {
      state.chats.friend.push({ id: uid("m"), who: "me", text: t("fromPost") + ": " + (post.text || ""), at: Date.now() });
      save();
      toast(t("sharedToChat"));
      refresh();
    } else if (kind === "profile") {
      setFlag(post, "reposted");
      toast(t("sharedToProfile"));
    } else {
      copyText(post.text || "");
    }
  }));
}

function copyText(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(() => toast(t("linkCopied"))).catch(() => fallbackCopy(text));
  } else fallbackCopy(text);
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); toast(t("linkCopied")); } catch (e) { /* ignore */ }
  ta.remove();
}

function confirmDelete(post) {
  openSheet({
    title: t("deletePost"),
    html: `<p class="muted">${esc(t("resetConfirm"))}</p>`,
    actions: [
      { label: t("cancel"), cls: "btn-outline" },
      { label: t("delete"), cls: "btn-danger", onClick: async () => {
        if (dbOn()) {
          const res = await removePost(post.id);
          if (res && res.error) { toast(t("feedSyncFailed")); return; }
          lastFeedKey = "";
          await syncFeed();
        } else {
          deletePost(post.id);
        }
        toast(t("postDeleted"));
        refresh();
      } }
    ]
  });
}

export function bind(root) {
  const people = root.querySelector("#openPeople");
  if (people) people.addEventListener("click", () => go("people"));
  const input = root.querySelector("#composerInput");
  input.addEventListener("input", (e) => {
    draft = e.target.value;
    e.target.style.height = "auto";
    e.target.style.height = Math.min(e.target.scrollHeight, 220) + "px";
  });

  root.querySelector("#publishBtn").addEventListener("click", publish);
  root.querySelector("#pickImage").addEventListener("click", () => root.querySelector("#fileInput").click());
  root.querySelector("#pickCamera").addEventListener("click", () => root.querySelector("#cameraInput").click());
  root.querySelector("#fileInput").addEventListener("change", (e) => { handleFile(e.target.files[0]); e.target.value = ""; });
  root.querySelector("#cameraInput").addEventListener("change", (e) => { handleFile(e.target.files[0]); e.target.value = ""; });

  const remove = root.querySelector("#removeMedia");
  if (remove) remove.addEventListener("click", () => { pendingMedia = null; refresh(); });

  root.querySelectorAll("[data-feedtab]").forEach((b) => b.addEventListener("click", () => {
    const next = b.getAttribute("data-feedtab");
    if (next === feedTab) return;
    feedTab = next;
    lastFeedKey = "";
    state.posts = [];
    refresh();
    syncFeed();
  }));

  bindPostActions(root);

  ensureFeed();
}

/* The same post actions are used on the home feed and on a post opened from
 * search or explore, so they are bound once per root. */
export function bindPostActions(root) {
  if (root.dataset.postActions === "1") return;
  root.dataset.postActions = "1";
  root.addEventListener("click", (e) => {
    const storyBtn = e.target.closest("[data-story]");
    if (storyBtn) {
      const val = storyBtn.getAttribute("data-story");
      if (val === "new") newStory(); else openStory(Number(val));
      return;
    }
    const openable = e.target.closest(".post-media img, .post-caption");
    if (openable) {
      const cardForPost = e.target.closest("[data-post]");
      if (cardForPost) { openPostScreen(cardForPost.getAttribute("data-post")); go("post"); return; }
    }
    const authorBtn = e.target.closest(".post-author[data-author]");
    if (authorBtn) {
      const who = authorBtn.getAttribute("data-author");
      if (who) { openMember(who); go("member"); return; }
    }
    const actBtn = e.target.closest("[data-act]");
    if (!actBtn) return;
    const card = e.target.closest("[data-post]");
    if (!card) return;
    const post = findPost(card.getAttribute("data-post"));
    if (!post) return;
    const act = actBtn.getAttribute("data-act");
    if (act === "like") { setFlag(post, "liked"); }
    else if (act === "save") { setFlag(post, "saved"); }
    else if (act === "repost") { setFlag(post, "reposted"); }
    else if (act === "share") { shareSheet(post); }
    else if (act === "delete") { confirmDelete(post); }
    else if (act === "comment") {
      const panel = card.querySelector(".comments");
      panel.hidden = !panel.hidden;
      if (!panel.hidden) { const field = panel.querySelector("input"); if (field) field.focus(); }
    }
  });

  root.addEventListener("submit", (e) => {
    const form = e.target.closest("[data-comment-form]");
    if (!form) return;
    e.preventDefault();
    const card = e.target.closest("[data-post]");
    if (!card) return;
    const field = form.querySelector("input");
    if (!field.value.trim()) return;
    const target = findPost(card.getAttribute("data-post"));
    if (!target) return;
    const body = field.value;
    field.value = "";
    submitComment(target, body);
  });
}
