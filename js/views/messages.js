/* Messages: the conversation list and one open thread, backed by Supabase. */
import { t, intlLocale } from "../i18n.js";
import { esc, icon, initials, gradientFor, refresh, toast, openSheet, closeSheet } from "../ui.js";
import { state } from "../store.js";
import { lastSeenOf } from "../last-seen.js";
import { messagingOn, inbox, thread, sendMessage, startConversation, hideConversation, searchMembers,
         threadRetention, setRetention, markRead, watchThread, DEFAULT_RETENTION, RETENTION_MODES } from "../messaging.js";

let rows = [];        // inbox rows from member_inbox()
let msgs = [];        // messages of the open thread
let open = null;      // { id, name, handle } while a thread is open
let draft = "";       // composer text, kept across re-renders
let loading = false;
let loaded = false;
let failure = "";
let lastKey = "";
let timer = null;
let retention = DEFAULT_RETENTION;
let retentionLoaded = false;
let readMarked = false;
let unwatch = null;
let live = false;

/* ---------- last seen ---------- */
function presenceText(iso) {
  if (!iso) return "";
  const then = Date.parse(iso);
  if (!then) return "";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins <= 2) return t("seenNow");
  let rel = "";
  try {
    const rtf = new Intl.RelativeTimeFormat(intlLocale(), { numeric: "auto" });
    if (mins < 60) rel = rtf.format(-mins, "minute");
    else if (mins < 1440) rel = rtf.format(-Math.round(mins / 60), "hour");
    else rel = rtf.format(-Math.round(mins / 1440), "day");
  } catch (e) { rel = ""; }
  return (t("lastSeenLabel") + " " + rel).trim();
}

/* ---------- formatting ---------- */
function fmtTime(ts) {
  try { return new Intl.DateTimeFormat(intlLocale(), { hour: "2-digit", minute: "2-digit" }).format(new Date(ts)); }
  catch (e) { return ""; }
}

function fmtWhen(ts) {
  if (!ts) return "";
  const then = new Date(ts);
  const now = new Date();
  const sameDay = then.toDateString() === now.toDateString();
  if (sameDay) return fmtTime(ts);
  const yesterday = new Date(now.getTime() - 86400000);
  if (then.toDateString() === yesterday.toDateString()) return t("msgYesterday");
  try { return new Intl.DateTimeFormat(intlLocale(), { day: "2-digit", month: "2-digit" }).format(then); }
  catch (e) { return ""; }
}

function avatar(name, cls) {
  return `<span class="avatar ${cls || ""}" aria-hidden="true" style="background-image:${gradientFor(name)}">${esc(initials(name))}</span>`;
}

function retLabel(mode) {
  return t({ off: "retOff", "24h": "ret24h", "7d": "ret7d", "90d": "ret90d", after_seen: "retAfterSeen" }[mode] || "retOff");
}

/* ---------- markup (pure, so the preview harness can render it) ---------- */
export function rowMarkup(row, mode) {
  const name = row.name || row.other_name || t("msgSomeone");
  const handle = row.handle || row.other_handle || "";
  if (mode === "pick") {
    return `<button class="thread-row" type="button" data-pick="${esc(row.id)}" data-name="${esc(name)}" data-handle="${esc(handle)}">
        ${avatar(name)}
        <span class="thread-body">
          <span class="thread-name">${esc(name)}</span>
          ${handle ? `<span class="thread-handle" dir="ltr">@${esc(handle)}</span>` : ""}
        </span>
        ${icon("send", "ic-sm")}
      </button>`;
  }
  return `<button class="thread-row" type="button" data-open="${esc(row.conversation)}" data-name="${esc(name)}" data-handle="${esc(handle)}">
      ${avatar(name)}
      <span class="thread-body">
        <span class="thread-name">${esc(name)}${handle ? `<span class="thread-handle" dir="ltr">@${esc(handle)}</span>` : ""}</span>
        <span class="thread-preview" dir="auto">${esc(row.last_body || t("msgNoMessages"))}</span>
      </span>
      <span class="thread-time">${esc(fmtWhen(row.last_at))}</span>
    </button>`;
}

export function inboxMarkup(list, note) {
  const head = `<div class="section-head">
      <h2>${esc(t("msgTitle"))}</h2>
      <button class="icon-btn" type="button" id="newChatBtn" aria-label="${esc(t("msgNewChat"))}">${icon("plus", "ic-sm")}</button>
    </div>`;
  const skeleton = `<div class="thread-list" id="inbox">
      ${[1, 2, 3].map(() => `<div class="sk-row"><span class="skeleton sk-avatar"></span>
        <span class="thread-body"><span class="skeleton sk-line w60"></span>
        <span class="skeleton sk-line w35" style="margin-top:6px;"></span></span></div>`).join("")}
    </div>`;
  const body = list.length
    ? `<div class="card thread-list" id="inbox">${list.map((r) => rowMarkup(r)).join("")}</div>`
    : `<div class="card card-pad" id="inbox">
        <div class="empty">${icon("msg")}
          <p><strong>${esc(t("msgInboxEmpty"))}</strong></p>
          <p class="tiny">${esc(t("msgInboxEmptyHint"))}</p>
        </div>
        <button class="btn btn-primary btn-block" type="button" id="newChatEmpty" style="margin-top:6px;">${esc(t("msgStartChat"))}</button>
      </div>`;
  return head + body + (note ? `<p class="tiny" style="margin-top:10px;">${esc(note)}</p>` : "");
}

export function threadMarkup(who, list) {
  const name = who.name || t("msgSomeone");
  const body = list.length
    ? list.map((m) => {
        const mine = m.sender === state.user.id;
        return `<div class="bubble ${mine ? "me" : "them"}" dir="auto"><span class="bubble-text">${esc(m.body)}</span><span class="bubble-meta">${esc(fmtTime(m.created_at))}${mine && m.pending ? " · " + esc(t("msgSending")) : ""}</span></div>`;
      }).join("")
    : `<div class="empty" style="margin:auto;">${icon("msg")}<p>${esc(t("msgThreadEmpty"))}</p></div>`;
  return `<div class="chat-head">
      <button class="icon-btn" type="button" id="threadBack" aria-label="${esc(t("msgBack"))}">${icon("back", "ic-sm")}</button>
      ${avatar(name)}
      <div class="grow">
        <div class="chat-name">${esc(name)}</div>
        ${who.presence ? `<span class="chat-presence">${esc(who.presence)}</span>` : (who.handle ? `<span class="thread-handle" dir="ltr">@${esc(who.handle)}</span>` : "")}
      </div>
      <button class="icon-btn" type="button" id="threadRet" aria-label="${esc(t("retTitle"))}">${icon("clock", "ic-sm")}</button>
      <button class="icon-btn" type="button" id="threadDelete" aria-label="${esc(t("msgDelete"))}">${icon("trash", "ic-sm")}</button>
    </div>
    ${retention !== "off" ? `<div class="chat-ret">${icon("clock", "ic-sm")}<span>${esc(retLabel(retention))}</span></div>` : ""}
    <div class="thread" id="thread" role="log" aria-live="polite">${body}</div>
    <form class="msg-form" id="msgForm">
      <input class="input" id="msgInput" type="text" autocomplete="off" value="${esc(draft)}"
             placeholder="${esc(t("msgComposerPlaceholder"))}" aria-label="${esc(t("msgComposerPlaceholder"))}" maxlength="2000" />
      <button class="icon-btn" type="submit" aria-label="${esc(t("send"))}">${icon("send")}</button>
    </form>`;
}

function skeletonInbox() {
  return `<div class="section-head"><h2>${esc(t("msgTitle"))}</h2></div>
    <div class="thread-list">
      ${[1, 2, 3, 4].map(() => `<div class="sk-row"><span class="skeleton sk-avatar"></span>
        <span class="thread-body"><span class="skeleton sk-line w60"></span>
        <span class="skeleton sk-line w35" style="margin-top:6px;"></span></span></div>`).join("")}
    </div>`;
}

/* ---------- view ---------- */
export function html() {
  if (!messagingOn()) return `<div class="card card-pad"><p class="muted">${esc(t("msgOffline"))}</p></div>`;
  if (!state.user.id) return `<div class="card card-pad"><p class="muted">${esc(t("msgSignIn"))}</p></div>`;
  if (open) return threadMarkup(open, msgs);
  if (!rows.length && loading) return skeletonInbox();
  return inboxMarkup(rows, failure);
}

export function bind(root) {
  root.querySelectorAll("[data-open]").forEach((b) => b.addEventListener("click", () => {
    open = { id: b.getAttribute("data-open"), name: b.getAttribute("data-name"), handle: b.getAttribute("data-handle") };
    msgs = []; lastKey = ""; loaded = false; draft = "";
    retentionLoaded = false; readMarked = false;
    refresh();
  }));

  const back = root.querySelector("#threadBack");
  if (back) back.addEventListener("click", () => {
    if (open && !readMarked) { readMarked = true; markRead(open.id); }
    open = null; msgs = []; lastKey = ""; loaded = false; draft = "";
    retentionLoaded = false; readMarked = false;
    refresh();
  });

  const del = root.querySelector("#threadDelete");
  if (del) del.addEventListener("click", () => {
    const target = open;
    if (!target) return;
    openSheet({
      title: t("msgDelete"),
      html: `<p class="muted">${esc(t("msgDeleteHint"))}</p>`,
      actions: [
        { label: t("cancel"), cls: "btn-outline" },
        { label: t("msgDelete"), cls: "btn-primary", onClick: async () => {
          const res = await hideConversation(target.id);
          if (res.error) { toast(t("msgSendFailed")); return; }
          toast(t("msgDeleted"));
          open = null; msgs = []; lastKey = ""; loaded = false;
          refresh();
        } }
      ]
    });
  });

  const retBtn = root.querySelector("#threadRet");
  if (retBtn) retBtn.addEventListener("click", openRetentionSheet);

  root.querySelectorAll("#newChatBtn, #newChatEmpty").forEach((b) => b.addEventListener("click", openPicker));

  const input = root.querySelector("#msgInput");
  if (input) {
    input.addEventListener("input", () => { draft = input.value; });
    root.querySelector("#msgForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const text = input.value;
      if (!text.trim()) return;
      submit(text);
    });
  }

  const log = root.querySelector("#thread");
  if (log) log.scrollTop = log.scrollHeight;

  if (open && !unwatch) {
    const id = open.id;
    unwatch = watchThread(id, () => load(), (status) => {
      const next = status === "SUBSCRIBED";
      if (next !== live) { live = next; }
    });
  }
  if (!open && unwatch) { unwatch(); unwatch = null; live = false; }
  ensureTimer();
  if (open && !retentionLoaded) {
    retentionLoaded = true;
    threadRetention(open.id).then((res) => { retention = res.data || DEFAULT_RETENTION; refresh(); });
  }
  if (!loaded && !loading) load();
}

/* ---------- data ---------- */
async function load() {
  if (!messagingOn() || !state.user.id) { loaded = true; return; }
  if (loading) return;
  loading = true;
  let changed = false;
  try {
    if (open) {
      const res = await thread(open.id);
      if (res.error) { if (!failure) { failure = t("msgLoadFailed"); changed = true; } }
      else {
        failure = "";
        const next = res.data || [];
        const key = next.map((m) => m.id).join(",");
        if (key !== lastKey) { msgs = next; lastKey = key; changed = true; }
        /* last seen of the other side of a one-to-one thread */
        const partner = next.find((m) => m.sender && m.sender !== state.user.id);
        if (partner && open) {
          const iso = await lastSeenOf(partner.sender);
          const presence = presenceText(iso);
          if (presence !== (open.presence || "")) { open.presence = presence; changed = true; }
        }
      }
    } else {
      const res = await inbox();
      if (res.error) { if (!failure) { failure = t("msgLoadFailed"); changed = true; } }
      else {
        failure = "";
        const next = res.data || [];
        const key = next.map((r) => r.conversation + ":" + (r.last_at || "")).join(",");
        if (key !== lastKey) { rows = next; lastKey = key; changed = true; }
      }
    }
  } catch (e) {
    if (!failure) { failure = t("msgLoadFailed"); changed = true; }
  }
  loading = false;
  loaded = true;
  if (changed) refresh();
}

function ensureTimer() {
  if (timer) return;
  timer = setInterval(() => {
    const onScreen = document.getElementById("thread") || document.getElementById("inbox");
    if (!onScreen) {
      if (open && !readMarked) { readMarked = true; markRead(open.id); }
      if (unwatch) { unwatch(); unwatch = null; live = false; }
      clearInterval(timer); timer = null; loaded = false; return;
    }
    if (document.visibilityState && document.visibilityState !== "visible") return;
    load();
  }, live ? 20000 : 4000);
}

async function submit(text) {
  const body = text.trim();
  if (!body || !open) return;
  const temp = { id: "pending-" + Date.now(), sender: state.user.id, body, created_at: new Date().toISOString(), pending: true };
  msgs = msgs.concat(temp);
  draft = "";
  refresh();
  const res = await sendMessage(open.id, body);
  if (res.error) {
    msgs = msgs.filter((m) => m.id !== temp.id);
    draft = body;
    toast(t("msgSendFailed"));
    refresh();
    return;
  }
  msgs = msgs.map((m) => (m.id === temp.id ? res.data : m));
  lastKey = "";
  refresh();
}

function openRetentionSheet() {
  if (!open) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `<p class="tiny" style="margin-bottom:10px;">${esc(t("retHint"))}</p>
    <div class="ret-list">${RETENTION_MODES.map((mode) => `
      <button class="ret-row" type="button" data-ret="${mode}" aria-pressed="${mode === retention}">
        <span>${esc(retLabel(mode))}</span>
        ${mode === retention ? icon("check", "ic-sm") : ""}
      </button>`).join("")}</div>`;
  openSheet({ title: t("retTitle"), node: wrap });
  wrap.querySelectorAll("[data-ret]").forEach((b) => b.addEventListener("click", async () => {
    const mode = b.getAttribute("data-ret");
    closeSheet();
    const res = await setRetention(open.id, mode);
    if (res.error) { toast(t("retFailed")); return; }
    retention = mode;
    toast(t("retSaved"));
    refresh();
  }));
}

function openPicker() {
  const wrap = document.createElement("div");
  wrap.innerHTML = `<div class="field">
      <input class="input" id="pickSearch" type="search" placeholder="${esc(t("msgSearchPeople"))}" aria-label="${esc(t("msgSearchPeople"))}" />
    </div>
    <div class="thread-list" id="pickList" style="margin-top:8px;"></div>`;
  openSheet({ title: t("msgPickMember"), node: wrap });
  const list = wrap.querySelector("#pickList");
  const field = wrap.querySelector("#pickSearch");
  let wait = null;

  const run = async () => {
    const res = await searchMembers(field.value.trim());
    const people = (res.data || []).filter((p) => p.id !== state.user.id);
    if (!people.length) {
      list.innerHTML = `<p class="tiny" style="padding:10px 2px;">${esc(t("msgNoPeople"))}</p>`;
      return;
    }
    list.innerHTML = people.map((p) => rowMarkup({ id: p.id, name: p.display_name, handle: p.handle }, "pick")).join("");
    list.querySelectorAll("[data-pick]").forEach((b) => b.addEventListener("click", async () => {
      const id = b.getAttribute("data-pick");
      const name = b.getAttribute("data-name");
      const handle = b.getAttribute("data-handle");
      closeSheet();
      const res2 = await startConversation(id);
      if (res2.error || !res2.data) { toast(t("msgLoadFailed")); return; }
      open = { id: res2.data, name, handle };
      msgs = []; lastKey = ""; loaded = false; draft = "";
      refresh();
    }));
  };

  field.addEventListener("input", () => { clearTimeout(wait); wait = setTimeout(run, 250); });
  run();
}
