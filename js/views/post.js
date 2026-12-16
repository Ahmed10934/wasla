/* One post, full screen: media, actions, likes, caption with mentions, every
 * comment, and a composer. Everything it writes goes to the database. */
import { t, intlLocale, dirOf } from "../i18n.js";
import { esc, icon, initials, gradientFor, refresh, toast, go } from "../ui.js";
import { state } from "../store.js";
import { loadPost, setLike, setSave, setRepost, addComment, memberByHandle } from "../feed-data.js";
import { openMember } from "./member.js";

let postId = null;
let post = null;
let loading = false;
let loaded = false;
let failure = "";
let draft = "";

export function openPost(id) {
  if (!id) return;
  if (id !== postId) {
    postId = id;
    post = null;
    loaded = false;
    failure = "";
    draft = "";
  }
}

function fmtTime(ts) {
  try {
    return new Intl.DateTimeFormat(intlLocale(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(ts));
  } catch (e) { return ""; }
}

/* @handle inside the caption opens that member's profile. */
function caption(text) {
  const parts = String(text || "").split(/(@[\w.\-]+)/g);
  return parts.map((part) => {
    if (/^@[\w.\-]+$/.test(part)) {
      return `<button class="mention" type="button" data-mention="${esc(part.slice(1))}">${esc(part)}</button>`;
    }
    return esc(part);
  }).join("");
}

export function html() {
  if (!post) {
    return `<div class="card card-pad"><div class="empty">${icon("image")}
        <p>${esc(failure || (loading ? t("exploreLoading") : t("postLoading")))}</p>
        <button class="btn btn-outline btn-sm" type="button" data-postback>${esc(t("back"))}</button>
      </div></div>`;
  }
  const mine = post.authorId === state.user.id;
  const media = post.media
    ? `<div class="post-media">${post.media.type === "video"
        ? `<video src="${esc(post.media.src)}" controls playsinline></video>`
        : `<img src="${esc(post.media.src)}" alt="" />`}</div>`
    : "";
  const comments = post.comments.length
    ? post.comments.map((c) => `<div class="comment" data-comment="${esc(c.id)}">
        <button class="avatar avatar-sm" type="button" data-commentauthor="${esc(c.authorId)}"
          style="background:${gradientFor(c.author)};--sz:26px;font-size:10px;">${esc(initials(c.author))}</button>
        <div class="comment-bubble"><strong>${esc(c.author)}</strong><span dir="auto">${esc(c.text)}</span>
          <span class="comment-when">${esc(fmtTime(c.at))}</span></div>
      </div>`).join("")
    : `<p class="tiny" style="margin:10px 2px;">${esc(t("postNoComments"))}</p>`;

  return `<div class="post-screen">
      <div class="post-head">
        <button class="icon-btn" type="button" data-postback aria-label="${esc(t("back"))}">${icon("back", "ic-sm")}</button>
        <button class="avatar avatar-sm" type="button" data-postauthors="${esc(post.authorId)}"
          style="background:${gradientFor(post.author)}">${esc(initials(post.author))}</button>
        <div class="grow">
          <button class="post-author" type="button" data-postauthors="${esc(post.authorId)}">${esc(post.author)}${mine ? ` <span class="pill pill-brand">${esc(t("youLabel"))}</span>` : ""}</button>
          <div class="post-meta"><span>${esc(fmtTime(post.at))}</span></div>
        </div>
      </div>
      ${media}
      <div class="post-actions">
        <button class="act like ${post.liked ? "is-on" : ""}" type="button" data-postact="like" aria-pressed="${post.liked}" aria-label="${esc(t("like"))}">${icon("heart")}</button>
        <button class="act" type="button" data-postact="comment" aria-label="${esc(t("comment"))}">${icon("comment")}</button>
        <button class="act ${post.reposted ? "is-on" : ""}" type="button" data-postact="repost" aria-pressed="${post.reposted}" aria-label="${esc(t("repost"))}">${icon("repeat")}</button>
        <span class="grow"></span>
        <button class="act save ${post.saved ? "is-on" : ""}" type="button" data-postact="save" aria-pressed="${post.saved}" aria-label="${esc(t("savePost"))}">${icon("bookmark")}</button>
      </div>
      ${(post.likes || post.reposts) ? `<div class="post-likes">${[
        post.likes ? `${esc(String(post.likes))} ${esc(t("like"))}` : "",
        post.reposts ? `${esc(String(post.reposts))} ${esc(t("repost"))}` : ""
      ].filter(Boolean).join(" · ")}</div>` : ""}
      ${post.text ? `<p class="post-caption"><strong>${esc(post.author)}</strong> <span dir="${dirOf(post.lang)}">${caption(post.text)}</span></p>` : ""}
      ${failure ? `<p class="tiny" style="margin:6px 2px;">${esc(failure)}</p>` : ""}
      <div class="post-comments">${comments}</div>
      <form class="comment-form" data-post-comment>
        <input class="input input-sm" type="text" maxlength="240" value="${esc(draft)}"
               placeholder="${esc(t("addComment"))}" aria-label="${esc(t("addComment"))}" />
        <button class="btn btn-sm btn-ghost" type="submit">${esc(t("send"))}</button>
      </form>
    </div>`;
}

async function load() {
  if (!postId || loading) return;
  loading = true;
  const res = await loadPost(postId);
  loading = false;
  if (res.error) { failure = t("feedSyncFailed"); post = null; loaded = true; refresh(); return; }
  post = res.post;
  failure = "";
  loaded = true;
  refresh();
}

async function act(kind) {
  if (!post) return;
  if (kind === "comment") {
    const field = document.querySelector("[data-post-comment] input");
    if (field) field.focus();
    return;
  }
  const next = !post[kind === "like" ? "liked" : kind === "save" ? "saved" : "reposted"];
  const fn = kind === "like" ? setLike : kind === "save" ? setSave : setRepost;
  const res = await fn(post.id, next);
  if (res.error) { toast(t("feedSyncFailed")); return; }
  await load();
}

async function submit(text) {
  const body = String(text || "").trim();
  if (!body || !post) return;
  const res = await addComment(post.id, body);
  if (res.error) { toast(t("feedSyncFailed")); return; }
  draft = "";
  await load();
}

export function bind(root) {
  root.querySelector("[data-postback]")?.addEventListener("click", () => go("home"));

  if (root.dataset.postDelegated !== "1") {
    root.dataset.postDelegated = "1";

    root.addEventListener("click", async (e) => {
      const actBtn = e.target.closest("[data-postact]");
      if (actBtn) { act(actBtn.getAttribute("data-postact")); return; }

      const authorBtn = e.target.closest("[data-postauthors], [data-commentauthor]");
      if (authorBtn) {
        const who = authorBtn.getAttribute("data-postauthors") || authorBtn.getAttribute("data-commentauthor");
        if (who) { openMember(who); go("member"); }
        return;
      }

      const mention = e.target.closest("[data-mention]");
      if (mention) {
        const id = await memberByHandle(mention.getAttribute("data-mention"));
        if (id) { openMember(id); go("member"); }
        else toast(t("mentionNotFound"));
      }
    });

    root.addEventListener("submit", (e) => {
      const form = e.target.closest("[data-post-comment]");
      if (!form) return;
      e.preventDefault();
      const field = form.querySelector("input");
      const value = field ? field.value : "";
      if (field) field.value = "";
      submit(value);
    });

    root.addEventListener("input", (e) => {
      if (e.target.closest("[data-post-comment]")) draft = e.target.value;
    });
  }

  if (!loaded) load();
}
