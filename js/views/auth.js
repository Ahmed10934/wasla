/* Sign-in / registration with mandatory voice verification. */
import { t } from "../i18n.js";
import { esc, icon, toast, refresh, go } from "../ui.js";
import { state, save, startVerification } from "../store.js";
import { backendOn, signInWithGoogle } from "../backend.js";

let recorder = null;
let chunks = [];
let recording = false;

function heroPoints() {
  return [
    ["mic", t("heroP1")],
    ["lock", t("heroP2")],
    ["users", t("heroP3")]
  ].map(([ic, text]) => `<div class="hero-point"><span class="dot">${icon(ic)}</span><span>${esc(text)}</span></div>`).join("");
}

function voiceStatus() {
  if (recording) return `<span class="rec-dot" style="display:inline-block;vertical-align:middle;margin-inline-end:6px"></span>${esc(t("recording"))}`;
  if (state.user.voice) return "✓ " + esc(t("recorded"));
  return "";
}

export function html() {
  return `<div class="auth">
    <div class="hero">
      <div class="hero-mark">${document.documentElement.lang === "ar" ? "و" : "W"}</div>
      <h1 class="hero-quote">${esc(t("quote"))}</h1>
      <p class="hero-sub">${esc(t("subtitle"))}</p>
      <div class="hero-points">${heroPoints()}</div>
    </div>
    <div class="card card-pad auth-card">
      <h2>${esc(t("signInTitle"))}</h2>
      <div class="stack" style="margin-top:16px;">
        ${backendOn() ? `<div class="auth-methods">
          <button class="method-btn" id="methodGoogle" type="button" aria-pressed="${state.user.method === "google"}" aria-label="${esc(t("googleBtn"))}">
            <svg class="g-badge" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4.1H24v7.8h12c-.2 2-1.5 5-4.4 7l6.7 5.2c4-3.7 6.8-9.1 6.8-15.9z"/><path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-6.9-5.4c-1.9 1.3-4.4 2.2-7.6 2.2-5.8 0-10.7-3.8-12.4-9.1l-7.1 5.5C8.1 41 15.4 46 24 46z"/><path fill="#FBBC05" d="M11.6 28.4A13.6 13.6 0 0 1 10.9 24c0-1.5.3-3 .7-4.4l-7.1-5.5A22 22 0 0 0 2 24c0 3.5.8 6.9 2.5 9.9z"/><path fill="#EA4335" d="M24 10.4c4.1 0 6.9 1.8 8.5 3.3l6.2-6C34.9 4.1 29.9 2 24 2 15.4 2 8.1 7 4.5 14.1l7.1 5.5C13.3 14.2 18.2 10.4 24 10.4z"/></svg>
            <span>Google</span>
          </button>
        </div>` : `
        <div class="field">
          <label for="nameInput">${esc(t("nameLabel"))}</label>
          <input class="input" id="nameInput" type="text" autocomplete="given-name" maxlength="40"
                 value="${esc(state.user.name || "")}" placeholder="${esc(t("namePlaceholder"))}" />
          <p class="err" id="nameErr" hidden>${esc(t("errName"))}</p>
        </div>
        <div class="auth-methods" role="group">
          <button class="method-btn" id="methodGoogle" type="button" aria-pressed="${state.user.method === "google"}" aria-label="${esc(t("googleBtn"))}">
            <svg class="g-badge" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-2.8-.4-4.1H24v7.8h12c-.2 2-1.5 5-4.4 7l6.7 5.2c4-3.7 6.8-9.1 6.8-15.9z"/><path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-6.9-5.4c-1.9 1.3-4.4 2.2-7.6 2.2-5.8 0-10.7-3.8-12.4-9.1l-7.1 5.5C8.1 41 15.4 46 24 46z"/><path fill="#FBBC05" d="M11.6 28.4A13.6 13.6 0 0 1 10.9 24c0-1.5.3-3 .7-4.4l-7.1-5.5A22 22 0 0 0 2 24c0 3.5.8 6.9 2.5 9.9z"/><path fill="#EA4335" d="M24 10.4c4.1 0 6.9 1.8 8.5 3.3l6.2-6C34.9 4.1 29.9 2 24 2 15.4 2 8.1 7 4.5 14.1l7.1 5.5C13.3 14.2 18.2 10.4 24 10.4z"/></svg>
            <span>Google</span>
          </button>
          <button class="method-btn" id="methodPhone" type="button" aria-pressed="${state.user.method === "phone"}">
            ${icon("msg", "ic-sm")}
            <span>${esc(t("phoneBtn"))}</span>
          </button>
        </div>
        <div class="field" id="phoneField" ${state.user.method === "phone" ? "" : "hidden"}>
          <label for="phoneInput">${esc(t("phoneBtn"))}</label>
          <input class="input" id="phoneInput" type="tel" inputmode="tel" dir="ltr" placeholder="${esc(t("phonePlaceholder"))}" />
        </div>
        <div class="voice-box ${state.user.voice ? "is-done" : ""}" id="voiceBox">
          <div class="row" style="align-items:flex-start;gap:10px;">
            ${icon("mic", "")}
            <div class="grow">
              <strong style="font-size:14px;">${esc(t("voiceTitle"))}</strong>
              <p class="hint" style="margin-top:3px;">${esc(t("voiceDesc"))}</p>
            </div>
          </div>
          <div class="row" style="margin-top:12px;gap:10px;flex-wrap:wrap;">
            <button class="btn btn-sm btn-outline" id="recordBtn" type="button">
              ${icon("mic", "ic-sm")}<span id="recordBtnText">${esc(recording ? t("cancel") : state.user.voice ? t("recordAgain") : t("record"))}</span>
            </button>
            <span class="tiny" id="voiceStatus">${voiceStatus()}</span>
          </div>
        </div>
        <button class="btn btn-primary btn-block" id="submitAuth" type="button">${esc(t("submit"))}</button>
        `}
        <p class="tiny" id="authNote">${esc(backendOn() ? t("backendNote") : t("demoNote"))}</p>
        ${backendOn() ? `<p class="tiny">${esc(t("moderatorAccountNotice"))}</p>` : ""}
        <p class="tiny"><a href="./privacy.html" target="_blank" rel="noopener">${esc(t("privacyLink"))}</a> · <a href="./terms.html" target="_blank" rel="noopener">${esc(t("termsLink"))}</a></p>
      </div>
    </div>
  </div>`;
}

async function toggleRecording() {
  if (recording) {
    if (recorder && recorder.state !== "inactive") recorder.stop();
    return;
  }
  const status = document.getElementById("voiceStatus");
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
    if (status) status.textContent = t("voiceUnsupported");
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.addEventListener("dataavailable", (e) => { if (e.data && e.data.size) chunks.push(e.data); });
    recorder.addEventListener("stop", () => {
      stream.getTracks().forEach((track) => track.stop());
      recording = false;
      if (chunks.length) { state.user.voice = true; save(); toast(t("recorded")); }
      refresh();
    });
    recorder.start();
    recording = true;
    refresh();
    setTimeout(() => { if (recording && recorder && recorder.state === "recording") recorder.stop(); }, 12000);
  } catch (err) {
    recording = false;
    if (status) status.textContent = t("voiceDenied");
  }
}


function submit() {
  const name = (document.getElementById("nameInput").value || "").trim();
  const err = document.getElementById("nameErr");
  if (!name) {
    err.hidden = false;
    document.getElementById("nameInput").focus();
    return;
  }
  err.hidden = true;
  if (!state.user.voice) {
    toast(t("voiceRequired"));
    document.getElementById("voiceBox").scrollIntoView({ block: "center", behavior: "smooth" });
    return;
  }
  startVerification(name, state.user.method || "google");
  go("pending");
}

export function bind(root) {
  root.querySelector("#recordBtn")?.addEventListener("click", toggleRecording);
  root.querySelector("#submitAuth")?.addEventListener("click", submit);
  root.querySelector("#nameInput")?.addEventListener("keydown", (e) => { if (e.key === "Enter") submit(); });
  root.querySelector("#methodGoogle").addEventListener("click", async () => {
    state.user.method = "google";
    save();
    if (backendOn()) {
      const res = await signInWithGoogle();
      if (res && res.error) toast(res.error.message || "Google sign-in failed");
      return;
    }
    refresh();
  });
  root.querySelector("#methodPhone")?.addEventListener("click", () => { state.user.method = "phone"; save(); refresh(); });
}
