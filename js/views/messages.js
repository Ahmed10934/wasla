/* Messages: a private notes space and one direct conversation. */
import { t, intlLocale } from "../i18n.js";
import { esc, icon, refresh } from "../ui.js";
import { state, sendMessage } from "../store.js";

let thread = "self";

function fmtTime(ts) {
  try { return new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" }).format(new Date(ts)); }
  catch (e) { return ""; }
}

export function html() {
  const msgs = state.chats[thread] || [];
  const body = msgs.length
    ? msgs.map((m) => `<div class="bubble ${m.who === "me" ? "me" : "them"}" dir="auto">${esc(m.text)}
        <span class="bubble-meta">${esc(fmtTime(m.at))}</span></div>`).join("")
    : `<div class="empty" style="margin:auto;">${icon(thread === "self" ? "lock" : "msg")}
        <p>${esc(thread === "self" ? t("msgEmptySelf") : t("msgEmptyFriend"))}</p></div>`;
  return `<div class="section-head">
      <h2>${esc(t("msgTitle"))}</h2>
      <span class="pill pill-accent">${icon("lock", "ic-sm")}${esc(t("privateLabel"))}</span>
    </div>
    <div class="card msg-panel">
      <div style="padding:12px 12px 0;">
        <div class="segmented" role="tablist">
          <button role="tab" data-thread="self" aria-selected="${thread === "self"}">${esc(t("tabSelf"))}</button>
          <button role="tab" data-thread="friend" aria-selected="${thread === "friend"}">${esc(t("tabFriend"))}</button>
        </div>
      </div>
      <div class="thread" id="thread" role="log" aria-live="polite">${body}</div>
      <form class="msg-form" id="msgForm">
        <input class="input" id="msgInput" type="text" autocomplete="off" placeholder="${esc(t("msgPlaceholder"))}" aria-label="${esc(t("msgPlaceholder"))}" />
        <button class="icon-btn" type="submit" aria-label="${esc(t("send"))}">${icon("send")}</button>
      </form>
    </div>
    <p class="tiny" style="margin-top:10px;display:flex;gap:7px;align-items:flex-start;">
      ${icon("info", "ic-sm")}<span>${esc(t("msgDemo"))}</span>
    </p>`;
}

export function bind(root) {
  root.querySelectorAll("[data-thread]").forEach((b) => b.addEventListener("click", () => {
    thread = b.getAttribute("data-thread");
    refresh();
  }));
  root.querySelector("#msgForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = root.querySelector("#msgInput");
    sendMessage(thread, input.value);
    refresh();
    const el = document.getElementById("thread");
    if (el) el.scrollTop = el.scrollHeight;
  });
  const el = root.querySelector("#thread");
  if (el) el.scrollTop = el.scrollHeight;
}
