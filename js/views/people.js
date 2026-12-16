/* Friends: find people on Wasla, message them, and see who you follow.
 * Following is not wired to the client yet, so the follow action says so
 * plainly instead of pretending to work. Messaging does work. */
import { t } from "../i18n.js";
import { esc, icon, initials, gradientFor, toast, refresh, go } from "../ui.js";
import { state } from "../store.js";
import { searchMembers, startConversation, messagingOn } from "../messaging.js";

let query = "";
let results = [];
let loading = false;
let loaded = false;
let failure = "";

export function setResults(list) { results = list; }

function personRow(p) {
  const name = p.display_name || t("msgSomeone");
  return `<div class="person-row">
      <span class="avatar" style="background:${gradientFor(name)}">${esc(initials(name))}</span>
      <span class="person-body">
        <strong>${esc(name)}</strong>
        ${p.handle ? `<span class="tiny" dir="ltr">@${esc(p.handle)}</span>` : ""}
      </span>
      <button class="btn btn-sm btn-soft" type="button" data-message="${esc(p.id)}"
              data-name="${esc(name)}" data-handle="${esc(p.handle || "")}">${esc(t("msgStartChat"))}</button>
    </div>`;
}

export function html() {
  const list = loading && !results.length
    ? `<div class="upd-empty">${icon("users", "ic-sm")}<span>${esc(t("peopleLoading"))}</span></div>`
    : results.length
      ? results.map(personRow).join("")
      : `<div class="upd-empty">${icon("users", "ic-sm")}<span>${esc(query ? t("msgNoPeople") : t("peopleEmpty"))}</span></div>`;
  return `<div class="ig-topbar"><span class="ig-brand">${esc(t("friendsTitle"))}</span></div>
    <div class="field">
      <input class="input" id="peopleSearch" type="search" value="${esc(query)}"
             placeholder="${esc(t("msgSearchPeople"))}" aria-label="${esc(t("msgSearchPeople"))}" />
    </div>
    ${failure ? `<p class="tiny" style="color:var(--danger);margin-top:8px;">${esc(failure)}</p>` : ""}
    <div class="upd-list" id="peopleList" style="margin-top:10px;">${list}</div>`;
}

export function bind(root) {
  const field = root.querySelector("#peopleSearch");
  let wait = null;
  field.addEventListener("input", () => {
    query = field.value;
    clearTimeout(wait);
    wait = setTimeout(() => load(), 250);
  });

  root.querySelectorAll("[data-message]").forEach((b) => b.addEventListener("click", async () => {
    const id = b.getAttribute("data-message");
    const name = b.getAttribute("data-name");
    const handle = b.getAttribute("data-handle");
    const res = await startConversation(id);
    if (res.error || !res.data) { toast(t("msgLoadFailed")); return; }
    go("messages");
  }));

  if (!loaded && !loading) load();
}

async function load() {
  if (!messagingOn() || !state.user.id) { loaded = true; return; }
  loading = true;
  const res = await searchMembers(query);
  loading = false;
  loaded = true;
  if (res.error) { failure = t("msgLoadFailed"); }
  else { failure = ""; results = (res.data || []).filter((p) => p.id !== state.user.id); }
  refresh();
}
