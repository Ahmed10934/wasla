/*
 * Complaints, reviews and site ratings.
 *
 * The form writes to public.reports: a member can insert her own row and read
 * it back, moderators read everything, nobody else sees anything. After a
 * successful insert we ping the notify-report Edge Function, which sends the
 * email from the server. The mail key never reaches the browser.
 */
import { t } from "./i18n.js";
import { esc, icon, toast, refresh } from "./ui.js";
import { state } from "./store.js";
import { client } from "./backend.js";
import { CONFIG } from "./config.js";

let kind = "rating";
let stars = 5;
let sending = false;

export function cardHtml() {
  return `<div class="card card-pad" style="margin-top:14px;">
    <div class="row" style="align-items:flex-start;gap:10px;">
      ${icon("msg", "")}
      <div class="grow">
        <strong style="font-size:15px;">${esc(t("fbTitle"))}</strong>
        <p class="hint" style="margin-top:4px;">${esc(t("fbIntro"))}</p>
      </div>
    </div>

    <div class="segmented" style="margin-top:12px;" role="group" aria-label="${esc(t("fbKind"))}">
      ${[["rating", "fbKindRating"], ["review", "fbKindReview"], ["complaint", "fbKindComplaint"]].map(([k, key]) => `
        <button type="button" data-fb-kind="${k}" aria-pressed="${kind === k}">${esc(t(key))}</button>`).join("")}
    </div>

    <div class="stars" style="margin-top:12px;display:flex;gap:4px;" role="group" aria-label="${esc(t("fbStars"))}">
      ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star ${n <= stars ? "is-on" : ""}" data-star="${n}" aria-label="${n}">${icon("heart", "ic-sm")}</button>`).join("")}
    </div>

    <div class="field" style="margin-top:12px;">
      <textarea class="input" id="fbText" rows="3" maxlength="2000" placeholder="${esc(t("fbPlaceholder"))}"></textarea>
    </div>
    <div class="field" style="margin-top:8px;">
      <input class="input" id="fbContact" type="text" maxlength="120" placeholder="${esc(t("fbContact"))}" />
    </div>

    <button class="btn btn-primary btn-block" id="fbSend" type="button" style="margin-top:12px;" ${sending ? "disabled" : ""}>
      ${esc(sending ? t("fbSending") : t("fbSend"))}
    </button>
    <p class="tiny" style="margin-top:8px;">${esc(t("fbPrivacy"))}</p>
  </div>`;
}

async function send() {
  if (sending) return;
  const sb = await client();
  if (!sb) { toast(t("fbNeedsSignIn")); return; }
  const { data: auth } = await sb.auth.getUser();
  const uid = auth && auth.user ? auth.user.id : null;
  if (!uid) { toast(t("fbNeedsSignIn")); return; }
  const body = (document.getElementById("fbText").value || "").trim();
  const contact = (document.getElementById("fbContact").value || "").trim();
  if (body.length < 3) { toast(t("fbTooShort")); return; }

  sending = true;
  refresh();
  try {
    const row = { reporter: uid, kind, stars: kind === "complaint" ? null : stars, body, reason: body.slice(0, 500), contact: contact || null };
    const ins = await sb.from("reports").insert(row).select("id").maybeSingle();
    if (ins.error) throw ins.error;

    const id = ins.data && ins.data.id ? ins.data.id : null;
    if (CONFIG.notifyEndpoint) {
      try {
        const { data: sess } = await sb.auth.getSession();
        const token = sess && sess.session ? sess.session.access_token : "";
        await fetch(CONFIG.notifyEndpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            apikey: CONFIG.supabaseAnonKey,
            authorization: "Bearer " + (token || CONFIG.supabaseAnonKey)
          },
          body: JSON.stringify({ report_id: id })
        });
      } catch (e) { /* the row is saved; email is best effort */ }
    }
    toast(t("fbSent"));
    const txt = document.getElementById("fbText");
    if (txt) txt.value = "";
  } catch (e) {
    toast(e && e.message ? e.message : t("fbFailed"));
  } finally {
    sending = false;
    refresh();
  }
}

export function bind(root) {
  root.querySelectorAll("[data-fb-kind]").forEach((b) => b.addEventListener("click", () => {
    kind = b.getAttribute("data-fb-kind");
    refresh();
  }));
  root.querySelectorAll("[data-star]").forEach((b) => b.addEventListener("click", () => {
    stars = Number(b.getAttribute("data-star"));
    refresh();
  }));
  const btn = root.querySelector("#fbSend");
  if (btn) btn.addEventListener("click", send);
}
