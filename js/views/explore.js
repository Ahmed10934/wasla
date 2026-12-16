/* Explore: search for accounts and hashtags, and a grid of what the community posted. */
import { t } from "../i18n.js";
import { esc, icon, initials, gradientFor, refresh, openSheet } from "../ui.js";
import { feedOn, searchAll, loadFeed } from "../feed-data.js";
import { postCard, bindPostActions, rememberPost } from "./feed.js";

let term = "";
let results = null;     // { accounts, posts, tags } while searching
let grid = [];          // tiles shown when the search box is empty
let loading = false;
let loaded = false;
let failure = "";
let timer = null;
let seq = 0;

function fmtWhen(ts) {
  if (!ts) return "";
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 60) return mins + "m";
  if (mins < 1440) return Math.round(mins / 60) + "h";
  return Math.round(mins / 1440) + "d";
}

function tile(post) {
  const inner = post.media && post.media.src
    ? (post.media.type === "video"
        ? `<span class="ex-play">${icon("image")}</span>`
        : `<img src="${esc(post.media.src)}" alt="" loading="lazy" />`)
    : `<span class="ex-text" dir="auto">${esc((post.text || "").slice(0, 90))}</span>`;
  return `<button class="ex-tile" type="button" data-expost="${esc(post.id)}">${inner}</button>`;
}

function accountRow(account) {
  const name = account.display_name || "";
  return `<button class="ex-account" type="button" data-exaccount="${esc(account.id)}"
      data-name="${esc(name)}" data-handle="${esc(account.handle || "")}" data-bio="${esc(account.bio || "")}">
      <span class="avatar" style="background:${gradientFor(name)}">${esc(initials(name))}</span>
      <span class="thread-body">
        <span class="thread-name">${esc(name)}</span>
        ${account.handle ? `<span class="thread-handle" dir="ltr">@${esc(account.handle)}</span>` : ""}
      </span>
    </button>`;
}

export function html() {
  const searching = Boolean(term.trim());
  let body = "";

  if (searching) {
    if (!results) {
      body = `<div class="ex-skeleton">${[1, 2, 3].map(() => `<div class="sk-row"><span class="skeleton sk-avatar"></span><span class="thread-body"><span class="skeleton sk-line w60"></span></span></div>`).join("")}</div>`;
    } else {
      const accounts = results.accounts.length
        ? `<div class="ex-group"><div class="ex-title">${esc(t("searchAccounts"))}</div>${results.accounts.map(accountRow).join("")}</div>`
        : "";
      const tags = (results.tags || []).length
        ? `<div class="ex-group"><div class="ex-title">${esc(t("searchHashtags"))}</div>
            ${results.tags.map((tag) => `<button class="ex-tag" type="button" data-extag="${esc(tag)}">#${esc(tag)}</button>`).join("")}</div>`
        : "";
      const posts = results.posts.length
        ? `<div class="ex-group"><div class="ex-title">${esc(t("searchPosts"))}</div>
            <div class="ex-grid">${results.posts.map(tile).join("")}</div></div>`
        : "";
      body = (accounts || tags || posts)
        ? accounts + tags + posts
        : `<div class="empty">${icon("spark")}<p>${esc(t("searchEmpty"))}</p></div>`;
    }
  } else if (!feedOn()) {
    body = `<div class="empty">${icon("spark")}<p>${esc(t("exploreOffline"))}</p></div>`;
  } else if (!grid.length) {
    body = `<div class="empty">${icon("spark")}<p>${esc(loading ? t("exploreLoading") : t("exploreEmpty"))}</p></div>`;
  } else {
    body = `<div class="ex-grid">${grid.map(tile).join("")}</div>`;
  }

  return `<div class="ex-head">
      <div class="ex-search">
        ${icon("globe", "ic-sm")}
        <input class="input input-sm" id="exInput" type="search" value="${esc(term)}"
               placeholder="${esc(t("searchPlaceholder"))}" aria-label="${esc(t("searchPlaceholder"))}" />
      </div>
    </div>
    ${failure ? `<p class="tiny" style="margin:8px 2px;">${esc(failure)}</p>` : ""}
    <div class="ex-body">${body}</div>`;
}

async function runSearch() {
  const mine = ++seq;
  const query = term.trim();
  if (!query) { results = null; refresh(); return; }
  loading = true;
  const res = await searchAll(query);
  if (mine !== seq) return;         // a newer keystroke won
  loading = false;
  if (res.error) { failure = t("feedSyncFailed"); results = null; }
  else { failure = ""; results = { accounts: res.accounts || [], posts: res.posts || [], tags: res.tags || [] }; }
  refresh();
}

async function loadGrid() {
  if (!feedOn()) { loaded = true; refresh(); return; }
  const res = await loadFeed("forYou");
  if (!res.error) grid = (res.posts || []).filter((p) => p.media || (p.text || "").trim());
  loaded = true;
  refresh();
}

function openPost(post) {
  rememberPost(post);
  const wrap = document.createElement("div");
  wrap.innerHTML = postCard(post);
  openSheet({ title: t("searchPostTitle"), node: wrap });
  bindPostActions(wrap);
}

export function bind(root) {
  const input = root.querySelector("#exInput");
  if (input) {
    let handle = null;
    input.addEventListener("input", (e) => {
      term = e.target.value;
      clearTimeout(handle);
      handle = setTimeout(runSearch, 350);
    });
  }

  if (root.dataset.exploreDelegated !== "1") {
    root.dataset.exploreDelegated = "1";
    root.addEventListener("click", (e) => {
      const tileBtn = e.target.closest("[data-expost]");
      if (tileBtn) {
        const id = tileBtn.getAttribute("data-expost");
        const post = grid.find((p) => p.id === id) || (results && results.posts.find((p) => p.id === id));
        if (post) openPost(post);
        return;
      }
      const tagBtn = e.target.closest("[data-extag]");
      if (tagBtn) {
        term = "#" + tagBtn.getAttribute("data-extag");
        refresh();
        runSearch();
        return;
      }
      const accountBtn = e.target.closest("[data-exaccount]");
      if (accountBtn) {
        const name = accountBtn.getAttribute("data-name") || "";
        const handle = accountBtn.getAttribute("data-handle") || "";
        const bio = accountBtn.getAttribute("data-bio") || "";
        const wrap = document.createElement("div");
        wrap.innerHTML = `<div class="stack" style="align-items:center;text-align:center;">
            <span class="avatar" style="background:${gradientFor(name)};--sz:72px;font-size:24px;">${esc(initials(name))}</span>
            <strong>${esc(name)}</strong>
            ${handle ? `<span class="thread-handle" dir="ltr">@${esc(handle)}</span>` : ""}
            ${bio ? `<p class="muted" dir="auto">${esc(bio)}</p>` : ""}
            <p class="tiny">${esc(t("profileSoon"))}</p>
          </div>`;
        openSheet({ title: name || t("searchAccounts"), node: wrap });
      }
    });
  }

  if (!loaded) loadGrid();

  if (!timer) {
    timer = setInterval(() => {
      if (!document.getElementById("exInput")) { clearInterval(timer); timer = null; loaded = false; return; }
      if (document.visibilityState && document.visibilityState !== "visible") return;
      if (!term.trim()) loadGrid();
    }, 20000);
  }
}
