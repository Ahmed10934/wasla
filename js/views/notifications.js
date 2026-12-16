/* Activity: likes, comments and follows aimed at this account, read straight
 * from the rows that already exist (no separate notification table). */
import { t, intlLocale } from "../i18n.js";
import { esc, icon, initials, gradientFor, refresh, go } from "../ui.js";
import { openMember } from "./member.js";
import { feedOn } from "../feed-data.js";
import { loadActivity, watchActivity } from "../feed-data.js";

let items = [];
let loaded = false;
let loading = false;
let failure = "";
let timer = null;
let unwatch = null;
let live = false;

function fmtWhen(ts) {
  if (!ts) return "";
  try {
    const mins = Math.round((Date.now() - ts) / 60000);
    const rtf = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
    if (mins < 60) return rtf.format(-Math.max(1, mins), "minute");
    if (mins < 1440) return rtf.format(-Math.round(mins / 60), "hour");
    return rtf.format(-Math.round(mins / 1440), "day");
  } catch (e) { return ""; }
}

function row(item) {
  const glyph = item.kind === "like" ? "heart" : item.kind === "comment" ? "comment" : "user";
  const text = item.kind === "like" ? t("actLiked")
    : item.kind === "comment" ? t("actCommented")
    : t("actFollowed");
  return `<div class="act-row" data-actmember="${esc(item.id || "")}">
      <span class="act-glyph act-${esc(item.kind)}">${icon(glyph, "ic-sm")}</span>
      <span class="avatar avatar-sm" style="background:${gradientFor(item.name)}">${esc(initials(item.name))}</span>
      <span class="thread-body">
        <span class="act-line"><strong>${esc(item.name || t("msgSomeone"))}</strong> ${esc(text)}</span>
        ${item.kind === "comment" && item.text ? `<span class="act-quote" dir="auto">${esc(item.text)}</span>` : ""}
      </span>
      <span class="act-when">${esc(fmtWhen(item.at))}</span>
    </div>`;
}

export function html() {
  if (!feedOn()) return `<div class="empty">${icon("heart")}<p>${esc(t("exploreOffline"))}</p></div>`;
  const list = items.length
    ? `<div class="card act-list">${items.map(row).join("")}</div>`
    : `<div class="card card-pad"><div class="empty">${icon("heart")}
        <p>${esc(loading ? t("exploreLoading") : t("actEmpty"))}</p>
        <p class="tiny">${esc(t("actEmptyHint"))}</p>
      </div></div>`;
  return `<div class="section-head">
      <h2>${esc(t("actTitle"))}</h2>
      <button class="icon-btn" type="button" id="actRefresh" aria-label="${esc(t("actRefresh"))}">${icon("clock", "ic-sm")}</button>
    </div>
    ${failure ? `<p class="tiny" style="margin:8px 2px;">${esc(failure)}</p>` : ""}
    ${list}`;
}

async function load() {
  if (loading) return;
  loading = true;
  const res = await loadActivity();
  loading = false;
  if (res.error) { if (!items.length) failure = t("feedSyncFailed"); }
  else { failure = ""; items = res.items || []; }
  loaded = true;
  refresh();
}

export function bind(root) {
  if (root.dataset.actDelegated !== "1") {
    root.dataset.actDelegated = "1";
    root.addEventListener("click", (e) => {
      const row = e.target.closest("[data-actmember]");
      if (!row) return;
      const id = row.getAttribute("data-actmember");
      if (!id) return;
      openMember(id);
      go("member");
    });
  }
  root.querySelector("#actRefresh")?.addEventListener("click", () => { loaded = false; load(); });
  if (!loaded) load();
  if (!unwatch && feedOn()) {
    unwatch = watchActivity(() => load(), (status) => { live = status === "SUBSCRIBED"; });
  }

  if (!timer) {
    timer = setInterval(() => {
      if (!document.getElementById("actRefresh")) {
        if (unwatch) { unwatch(); unwatch = null; live = false; }
        clearInterval(timer); timer = null; loaded = false; return;
      }
      if (document.visibilityState && document.visibilityState !== "visible") return;
      load();
    }, live ? 20000 : 6000);
  }
}
