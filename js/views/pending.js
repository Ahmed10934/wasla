/* Waiting room: shown while a moderator has not approved the account yet. */
import { t } from "../i18n.js";
import { esc, icon, openSheet, toast, go, refresh } from "../ui.js";
import { state, approveRequest, rejectRequest } from "../store.js";

export function html() {
  const steps = [["pendingStep1", "done"], ["pendingStep2", "done"], ["pendingStep3", "now"]];
  return `<div class="card pending">
    <div class="pending-icon">${icon("shield", "ic-lg")}</div>
    <h2>${esc(t("pendingTitle"))}</h2>
    <p class="muted" style="margin-top:8px;">${esc(t("pendingBody"))}</p>
    <div class="timeline">
      ${steps.map(([key, cls]) => `
        <div class="tl-step is-${cls}">
          <span class="tl-mark">${cls === "done" ? icon("check") : "3"}</span>
          <span class="tl-body"><strong>${esc(t(key))}</strong></span>
        </div>`).join("")}
    </div>
    <p class="tiny" style="margin-top:14px;">${esc(t("pendingAdminHint"))}</p>
    <div class="row" style="justify-content:center;margin-top:14px;gap:10px;flex-wrap:wrap;">
      <button class="btn btn-primary" id="pendingAdminBtn" type="button">${esc(t("openAdmin"))}</button>
      <button class="btn btn-outline" id="pendingResubmit" type="button">${esc(t("resubmit"))}</button>
    </div>
  </div>`;
}

export function openAdminPanel() {
  const wrap = document.createElement("div");
  wrap.innerHTML = `<p class="tiny" style="margin-bottom:10px;">${esc(t("adminNote"))}</p>` +
    (state.queue.length
      ? state.queue.map((q) => `
        <div class="req" data-req="${esc(q.id)}">
          <div class="avatar avatar-sm" style="background:${"linear-gradient(140deg,#B02A5B,#E0729B)"}">${esc((q.name || "?").charAt(0).toUpperCase())}</div>
          <div class="grow">
            <div class="strong" style="font-size:14px;">${esc(q.name)}</div>
            <div class="row" style="gap:6px;margin-top:4px;">
              <span class="voice-chip">${icon("mic", "ic-sm")}${esc(t("recorded"))}</span>
            </div>
          </div>
          <div class="req-actions">
            <button class="btn btn-sm btn-primary" data-approve="${esc(q.id)}" type="button">${esc(t("approve"))}</button>
            <button class="btn btn-sm btn-outline" data-reject="${esc(q.id)}" type="button">${esc(t("reject"))}</button>
          </div>
        </div>`).join("")
      : `<p class="muted">${esc(t("adminEmpty"))}</p>`);
  openSheet({ title: t("adminTitle"), node: wrap });

  wrap.querySelectorAll("[data-approve]").forEach((b) => b.addEventListener("click", () => {
    approveRequest(b.getAttribute("data-approve"));
    openSheet({ title: t("adminApproved"), html: `<p class="muted">${esc(t("adminNote"))}</p>` });
    go("home");
  }));
  wrap.querySelectorAll("[data-reject]").forEach((b) => b.addEventListener("click", () => {
    rejectRequest(b.getAttribute("data-reject"));
    go("auth");
    toast(t("adminRejected"));
  }));
}

export function bind(root) {
  root.querySelector("#pendingAdminBtn").addEventListener("click", openAdminPanel);
  root.querySelector("#pendingResubmit").addEventListener("click", () => go("auth"));
}
