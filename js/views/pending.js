/* Waiting room: verification first, then the moderator queue. */
import { t } from "../i18n.js";
import { esc, icon, toast, go, refresh } from "../ui.js";
import { state } from "../store.js";
import * as verification from "../verification.js";

function timeline() {
  const steps = [["pendingStep1", "done"], ["pendingStep2", "done"], ["pendingStep3", "now"]];
  return `<div class="timeline">
      ${steps.map(([key, cls]) => `
        <div class="tl-step is-${cls}">
          <span class="tl-mark">${cls === "done" ? icon("check") : "3"}</span>
          <span class="tl-body"><strong>${esc(t(key))}</strong></span>
        </div>`).join("")}
    </div>`;
}

export function html() {
  if (!state.user.verifySubmitted) {
    return `<div class="card pending">
        <div class="pending-icon">${icon("shield", "ic-lg")}</div>
        <h2>${esc(t("verifStepTitle"))}</h2>
        <p class="muted" style="margin-top:8px;">${esc(t("verifStepBody"))}</p>
      </div>
      ${verification.cardHtml()}`;
  }
  return `<div class="card pending">
    <div class="pending-icon">${icon("shield", "ic-lg")}</div>
    <h2>${esc(t("pendingTitle"))}</h2>
    <p class="muted" style="margin-top:8px;">${esc(t("pendingBody"))}</p>
    ${timeline()}
    <p class="tiny" style="margin-top:14px;">${esc(t("verifModeratorNote"))}</p>
    <div class="row" style="justify-content:center;margin-top:14px;gap:10px;flex-wrap:wrap;">
      <button class="btn btn-outline" id="pendingResubmit" type="button">${esc(t("resubmit"))}</button>
    </div>
  </div>`;
}

export function bind(root) {
  const back = root.querySelector("#pendingResubmit");
  if (back) back.addEventListener("click", () => {
    state.user.verifySubmitted = false;
    verification.reset();
    refresh();
  });
  verification.bind(root);
}

export function leave() { verification.reset(); }
