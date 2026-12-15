/*
 * Moderator view.
 *
 * Nothing here decides access. The hidden entry only appears after the database
 * says this account is a moderator (public.whoami), and every read and write is
 * re-checked by row-level security on the server: a visitor who guesses the view
 * gets empty lists, and decide_verification() refuses anyone who is not a
 * moderator. The interface is a convenience, the database is the lock.
 */
import { t } from "../i18n.js";
import { esc, icon, initials, gradientFor, toast, refresh, go } from "../ui.js";
import { state } from "../store.js";
import { client, changeProjectAdminPassword } from "../backend.js";
import { verificationPaths } from "../verification-paths.js";

let tab = "queue";
let queue = [];
let reports = [];
let loading = false;
let loaded = false;

function when(ts) {
  try { return new Date(ts).toLocaleString(); } catch (e) { return ""; }
}

async function load() {
  const sb = await client();
  if (!sb) return;
  loading = true;
  refresh();
  const [q, r] = await Promise.all([
    sb.from("verification_requests")
      .select("id, profile, audio_path, photo_path, pledge, status, created_at, profiles:profile(display_name)")
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(50),
    sb.from("reports")
      .select("id, kind, stars, body, contact, status, created_at, reporter, target_profile, target_post")
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(50)
  ]);
  if (q.error || r.error) toast(t("fbFailed"));
  queue = (q.data || []);
  reports = (r.data || []);
  loading = false;
  loaded = true;
  refresh();
}

function queueList() {
  if (loading && !loaded) return `<p class="muted">…</p>`;
  if (!queue.length) return `<div class="empty">${icon("shield")}<p>${esc(t("adminEmpty"))}</p></div>`;
  return queue.map((q) => {
    const paths = verificationPaths(q);
    const name = (q.profiles && q.profiles.display_name) || "—";
    return `<div class="req" data-req="${esc(q.id)}">
      <div class="avatar avatar-sm" style="background:${gradientFor(name)}">${esc(initials(name))}</div>
      <div class="grow">
        <div class="strong" style="font-size:14px;">${esc(name)}</div>
        <div class="tiny">${esc(when(q.created_at))}</div>
        <div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap;">
          <span class="voice-chip">${icon("mic", "ic-sm")}${q.audio_path ? esc(t("recorded")) : "—"}</span>
          ${q.photo_path ? `<span class="voice-chip">${icon("image", "ic-sm")}${esc(t("adminPhoto"))}</span>` : ""}
          ${q.pledge ? `<span class="voice-chip">${icon("check", "ic-sm")}${esc(t("adminPledge"))}</span>` : ""}
        </div>
        ${paths ? `<div style="margin-top:8px;">
          <div class="tiny">${esc(t("adminAudio"))}</div>
          <audio controls preload="none" data-audio="${esc(q.audio_path)}" style="width:100%;max-width:320px;margin-top:4px;"></audio>
        </div>` : ""}
        ${paths?.[1] ? `<button class="btn btn-sm btn-outline" data-photo="${esc(q.photo_path)}" type="button" style="margin-top:8px;">${icon("image", "ic-sm")}${esc(t("adminPhotoOpen"))}</button>` : ""}
      </div>
      <div class="req-actions">
        <button class="btn btn-sm btn-primary" data-approve="${esc(q.id)}" type="button">${esc(t("approve"))}</button>
        <button class="btn btn-sm btn-outline" data-reject="${esc(q.id)}" type="button">${esc(t("reject"))}</button>
      </div>
    </div>`;
  }).join("");
}

function reportList() {
  if (!reports.length) return `<div class="empty">${icon("info")}<p>${esc(t("adminReportsEmpty"))}</p></div>`;
  return reports.map((r) => `
    <div class="req" data-report="${esc(r.id)}">
      <div class="grow">
        <div class="strong" style="font-size:14px;">${esc(t("kind_" + r.kind) || r.kind)}${r.stars ? ` · ${"★".repeat(r.stars)}` : ""}</div>
        <p class="muted" style="font-size:13px;margin:4px 0;" dir="auto">${esc(r.body || "")}</p>
        <div class="tiny">${esc(when(r.created_at))}${r.contact ? ` · ${esc(r.contact)}` : ""}</div>
      </div>
      <div class="req-actions">
        <button class="btn btn-sm btn-outline" data-handle="${esc(r.id)}" type="button">${esc(t("adminHandled"))}</button>
      </div>
    </div>`).join("");
}

export function html() {
  if (!state.user.moderator) {
    return `<div class="empty">${icon("lock")}<p>${esc(t("adminLocked"))}</p></div>`;
  }
  return `<div class="section-head"><h2>${esc(t("adminTitle"))}</h2>
      <button class="btn btn-sm btn-outline" id="adminRefresh" type="button">${esc(t("refreshLabel"))}</button>
    </div>
    <div class="seg" role="tablist">
      <button class="seg-btn ${tab === "queue" ? "is-on" : ""}" data-admin-tab="queue" type="button">${esc(t("adminQueue"))}</button>
      <button class="seg-btn ${tab === "reports" ? "is-on" : ""}" data-admin-tab="reports" type="button">${esc(t("adminReports"))}</button>
    </div>
    <div class="card card-pad" style="margin-top:12px;">
      ${tab === "queue" ? queueList() : reportList()}
    </div>
    <details class="card card-pad" style="margin-top:12px;">
      <summary>${esc(t('adminPasswordChange'))}</summary>
      <p class="hint" style="margin:8px 0;">${esc(t('adminPasswordHelp'))}</p>
      <form id="adminPasswordChange" class="stack">
        <label for="newAdminPassword">${esc(t('adminNewPassword'))}</label>
        <input class="input" id="newAdminPassword" type="password" autocomplete="new-password" required minlength="18" maxlength="72" />
        <label for="confirmAdminPassword">${esc(t('adminConfirmPassword'))}</label>
        <input class="input" id="confirmAdminPassword" type="password" autocomplete="new-password" required minlength="18" maxlength="72" />
        <div class="hint" role="status" id="adminPasswordStatus"></div>
        <button type="submit" class="btn btn-primary">${esc(t('save'))}</button>
      </form>
    </details>`;
}

export function bind(root) {
  root.querySelector('#adminPasswordChange')?.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget, button = form.querySelector('button[type=submit]');
    const input = form.querySelector('#newAdminPassword'), confirmation = form.querySelector('#confirmAdminPassword');
    const status = form.querySelector('#adminPasswordStatus');
    if (button.disabled) return;
    if (input.value !== confirmation.value) { status.textContent = t('adminPasswordMismatch'); return; }
    button.disabled = true;
    try {
      status.textContent = t(await changeProjectAdminPassword(input.value) ? 'adminPasswordSaved' : 'adminPasswordFailed');
    } catch { status.textContent = t('adminPasswordFailed'); }
    finally { input.value = confirmation.value = ''; button.disabled = false; }
  });
  const r = root.querySelector("#adminRefresh");
  if (r) r.addEventListener("click", () => { loaded = false; load(); });
  root.querySelectorAll("[data-admin-tab]").forEach((b) => b.addEventListener("click", () => {
    tab = b.getAttribute("data-admin-tab");
    refresh();
  }));
  root.querySelectorAll("[data-approve],[data-reject]").forEach((b) => b.addEventListener("click", async () => {
    const approve = b.hasAttribute("data-approve");
    const id = b.getAttribute(approve ? "data-approve" : "data-reject");
    const sb = await client();
    if (!sb) return;
    /* A declined request is deleted immediately, and the database cannot remove
       storage objects itself (Supabase blocks it), so the files go first: if the
       delete fails we do not record a rejection whose files are still sitting
       there. An approved clip keeps its 7-day clock and is swept later. */
    if (!approve) {
      const req = queue.find((x) => x.id === id);
      const paths = verificationPaths(req);
      if (!paths) { toast(t("adminAudioFailed")); return; }
      if (paths.length) {
        const del = await sb.storage.from("verification").remove(paths);
        if (del.error) { toast(del.error.message); return; }
      }
    }
    const { error } = await sb.rpc("decide_verification", { request_id: id, approve });
    if (error) { toast(error.message); return; }
    toast(t(approve ? "adminApproved" : "adminRejected"));
    loaded = false;
    load();
  }));
  /* The moderator has to hear the clip, not just see that one exists: sign a
     short-lived URL for it, and the same for the blurred photo. Both are read
     through the moderator's own session, so RLS decides who gets them. */
  root.querySelectorAll("audio[data-audio]").forEach(async (el) => {
    const sb = await client();
    if (!sb) return;
    const { data, error } = await sb.storage.from("verification").createSignedUrl(el.getAttribute("data-audio"), 600);
    if (error || !data) { toast(t("adminAudioFailed")); return; }
    el.src = data.signedUrl;
  });
  root.querySelectorAll("[data-photo]").forEach((b) => b.addEventListener("click", async () => {
    const sb = await client();
    if (!sb) return;
    const { data, error } = await sb.storage.from("verification").createSignedUrl(b.getAttribute("data-photo"), 300);
    if (error || !data) { toast(t("adminAudioFailed")); return; }
    window.open(data.signedUrl, "_blank", "noopener");
  }));
  root.querySelectorAll("[data-handle]").forEach((b) => b.addEventListener("click", async () => {
    const sb = await client();
    if (!sb) return;
    const { error } = await sb.from("reports").update({ status: "closed" }).eq("id", b.getAttribute("data-handle"));
    if (error) { toast(error.message); return; }
    loaded = false;
    load();
  }));
  if (!loaded && !loading) load();
}

export function reset() {
  loaded = false;
  queue = [];
  reports = [];
  tab = "queue";
}
