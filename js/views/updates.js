/* Updates: WhatsApp-shaped statuses at the top, then the community channels
 * (posts from the people you follow), then suggested channels to follow.
 * Channels are the community feed itself: any member posts and it reaches
 * their followers. The follow graph is not wired to the client yet, so the
 * channels list shows the posts the community shows today, and the suggestions
 * slot says plainly that it has nothing to suggest. */
import { t, intlLocale, dirOf } from "../i18n.js";
import { esc, icon, initials, gradientFor, refresh } from "../ui.js";
import { state, visiblePosts } from "../store.js";
import { openStory } from "./feed.js";

function fmtWhen(ts) {
  try { return new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" }).format(new Date(ts)); }
  catch (e) { return ""; }
}

function ring(author, seen) {
  return `<span class="story-ring ${seen ? "is-seen" : ""}"><span class="story-inner">
      <span class="avatar" style="background:${gradientFor(author)}">${esc(initials(author))}</span>
    </span></span>`;
}

function channelRow(post) {
  const preview = (post.text || "").slice(0, 90);
  return `<button class="upd-row" type="button" data-channel="${esc(post.id)}">
      <span class="upd-ring is-channel"><span class="avatar" style="background:${gradientFor(post.author)}">${esc(initials(post.author))}</span></span>
      <span class="upd-body">
        <strong>${esc(post.author)}</strong>
        <span class="tiny" dir="${dirOf(post.lang)}">${esc(preview)}</span>
      </span>
      <span class="tiny">${esc(fmtWhen(post.at))}</span>
    </button>`;
}

export function html() {
  const mine = `<button class="upd-row" type="button" id="addStatus">
      <span class="upd-ring is-you"><span class="upd-plus">${icon("plus", "ic-sm")}</span></span>
      <span class="upd-body">
        <strong>${esc(t("myStatus"))}</strong>
        <span class="tiny">${esc(t("addStatusHint"))}</span>
      </span>
      <span class="icon-btn" aria-hidden="true">${icon("camera", "ic-sm")}</span>
    </button>`;

  const statuses = state.stories.length
    ? state.stories.map((s, i) => `
      <button class="upd-row" type="button" data-story="${i}">
        ${ring(s.author, state.seen.includes(s.id))}
        <span class="upd-body">
          <strong>${esc(s.author)}</strong>
          <span class="tiny">${esc(fmtWhen(s.at || Date.now()))}</span>
        </span>
      </button>`).join("")
    : `<div class="upd-empty">${icon("spark", "ic-sm")}<span>${esc(t("updatesEmpty"))}</span></div>`;

  const posts = visiblePosts();
  const channels = posts.length
    ? posts.slice(0, 12).map(channelRow).join("")
    : `<div class="upd-empty">${icon("users", "ic-sm")}<span>${esc(t("channelsEmpty"))}</span></div>`;

  return `<div class="ig-topbar"><span class="ig-brand">${esc(t("navUpdates"))}</span></div>
    ${mine}
    <div class="upd-head">${esc(t("recentUpdates"))}</div>
    <div class="upd-list" id="statusList">${statuses}</div>

    <div class="upd-head">${esc(t("channelsTitle"))}</div>
    <div class="upd-list" id="channelList">${channels}</div>

    <div class="upd-head">${esc(t("channelSuggestions"))}</div>
    <div class="upd-list" id="channelSuggestions">
      <div class="upd-empty">${icon("spark", "ic-sm")}<span>${esc(t("suggestionsEmpty"))}</span></div>
    </div>`;
}

export function bind(root) {
  root.querySelectorAll("[data-story]").forEach((b) => b.addEventListener("click", () => {
    openStory(Number(b.getAttribute("data-story")));
  }));
  root.querySelectorAll("[data-channel]").forEach((b) => b.addEventListener("click", () => {
    const id = b.getAttribute("data-channel");
    const card = document.querySelector(`[data-post="${id}"]`);
    if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
    else refresh();
  }));
  const add = root.querySelector("#addStatus");
  if (add) add.addEventListener("click", () => { refresh(); });
}
