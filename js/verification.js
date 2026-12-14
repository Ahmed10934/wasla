/*
 * Voice verification.
 *
 * What this does, honestly:
 *   1. records 5-10 seconds of the member's voice,
 *   2. runs a first-pass analysis in the browser (length, loudness, how much of
 *      the clip is silence) - this is a FILTER that catches empty or obviously
 *      wrong clips, NOT proof that the speaker is who she says she is,
 *   3. optionally captures a blurred photo for a human moderator,
 *   4. uploads both to the private "verification" bucket under her own folder,
 *   5. writes a verification_requests row that only a moderator can read.
 *
 * Nothing here is public: the bucket is private, the row is protected by RLS,
 * and the moderator decides. The interface says so in plain words.
 */
import { t } from "./i18n.js";
import { esc, icon, toast, refresh } from "./ui.js";
import { state, save } from "./store.js";
import { client } from "./backend.js";

export const MIN_MS = 5000;
export const MAX_MS = 10000;

let recorder = null;
let chunks = [];
let startedAt = 0;
let timer = null;
let elapsed = 0;
let voiceBlob = null;
let photoBlob = null;
let analysis = null;
let pledge = false;
let busy = false;

export function reset() {
  recorder = null; chunks = []; startedAt = 0; elapsed = 0;
  voiceBlob = null; photoBlob = null; analysis = null; pledge = false; busy = false;
  if (timer) { clearInterval(timer); timer = null; }
}

function fmt(ms) { return (ms / 1000).toFixed(1) + "s"; }

function analysisLine() {
  if (!analysis) return "";
  const parts = [
    `${t("verifLength")}: ${fmt(analysis.ms)}`,
    `${t("verifLoud")}: ${Math.round(analysis.rms * 100)}%`,
    `${t("verifSilence")}: ${Math.round(analysis.silence * 100)}%`
  ];
  return parts.join(" · ");
}

export function cardHtml() {
  const ready = Boolean(voiceBlob) && analysis && analysis.ok;
  const pct = Math.min(100, Math.round((elapsed / MAX_MS) * 100));
  return `<div class="card card-pad" style="margin-top:14px;">
    <div class="row" style="align-items:flex-start;gap:10px;">
      ${icon("mic", "")}
      <div class="grow">
        <strong style="font-size:15px;">${esc(t("verifTitle"))}</strong>
        <p class="hint" style="margin-top:4px;">${esc(t("verifIntro"))}</p>
      </div>
    </div>

    <div class="rec-bar" aria-hidden="true"><span id="recFill" style="width:${pct}%"></span></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:10px;">
      <button class="btn btn-sm ${recorder ? "btn-outline" : "btn-primary"}" id="recBtn" type="button" ${busy ? "disabled" : ""}>
        ${icon("mic", "ic-sm")}<span id="recBtnText">${esc(recorder ? t("verifStop") : voiceBlob ? t("verifAgain") : t("verifStart"))}</span>
      </button>
      <span class="tiny" id="recStatus">${recorder ? esc(fmt(elapsed)) + " / 10s" : voiceBlob ? "✓ " + esc(t("verifRecorded")) : esc(t("verifHint5to10"))}</span>
    </div>

    ${analysis ? `<p class="tiny" id="recAnalysis" style="margin-top:8px;display:flex;gap:6px;align-items:flex-start;">
        ${icon(analysis.ok ? "check" : "info", "ic-sm")}<span>${esc(analysisLine())}</span>
      </p>
      <p class="tiny" style="margin-top:4px;color:var(--muted);">${esc(t("verifFilterNote"))}</p>` : ""}

    <hr class="hr" />
    <div class="row" style="gap:10px;flex-wrap:wrap;align-items:center;">
      <button class="btn btn-sm btn-outline" id="photoBtn" type="button" ${busy ? "disabled" : ""}>
        ${icon("camera", "ic-sm")}<span>${esc(photoBlob ? t("verifPhotoAgain") : t("verifPhoto"))}</span>
      </button>
      <span class="tiny" id="photoStatus">${photoBlob ? "✓ " + esc(t("verifPhotoDone")) : esc(t("verifPhotoHint"))}</span>
    </div>

    <label class="pledge" style="display:flex;gap:9px;align-items:flex-start;margin-top:14px;font-size:13px;">
      <input type="checkbox" id="pledgeBox" ${pledge ? "checked" : ""} />
      <span>${esc(t("verifPledge"))}</span>
    </label>

    <p class="tiny" style="margin-top:10px;display:flex;gap:6px;align-items:flex-start;">
      ${icon("lock", "ic-sm")}<span>${esc(t("verifStorageNote"))}</span>
    </p>

    <button class="btn btn-primary btn-block" id="verifSubmit" type="button" style="margin-top:12px;" ${ready && pledge && !busy ? "" : "disabled"}>
      ${esc(busy ? t("verifSending") : t("verifSubmit"))}
    </button>
  </div>`;
}

async function startRecording() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
    toast(t("voiceUnsupported"));
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    chunks = [];
    recorder = new MediaRecorder(stream);
    recorder.addEventListener("dataavailable", (e) => { if (e.data && e.data.size) chunks.push(e.data); });
    recorder.addEventListener("stop", async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      if (timer) { clearInterval(timer); timer = null; }
      const ms = Date.now() - startedAt;
      recorder = null;
      const type = chunks[0] && chunks[0].type ? chunks[0].type : "audio/webm";
      voiceBlob = new Blob(chunks, { type });
      analysis = await analyse(voiceBlob, ms);
      if (!analysis.ok) toast(t("verifTooShort"));
      refresh();
    });
    startedAt = Date.now();
    elapsed = 0;
    recorder.start();
    timer = setInterval(() => {
      elapsed = Date.now() - startedAt;
      const fill = document.getElementById("recFill");
      const status = document.getElementById("recStatus");
      if (fill) fill.style.width = Math.min(100, Math.round((elapsed / MAX_MS) * 100)) + "%";
      if (status) status.textContent = fmt(elapsed) + " / 10s";
      if (elapsed >= MAX_MS && recorder && recorder.state === "recording") recorder.stop();
    }, 120);
    refresh();
  } catch (e) {
    recorder = null;
    toast(t("voiceDenied"));
  }
}

/* First pass only: length, loudness and how much of the clip is silence. */
async function analyse(blob, ms) {
  const base = { ms, rms: 0, silence: 1, ok: false };
  try {
    const buf = await blob.arrayBuffer();
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return { ...base, ok: ms >= MIN_MS && ms <= MAX_MS + 1500 };
    const ctx = new Ctx();
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const data = audio.getChannelData(0);
    let sum = 0, quiet = 0;
    const step = Math.max(1, Math.floor(data.length / 20000));
    let count = 0;
    for (let i = 0; i < data.length; i += step) {
      const v = data[i];
      sum += v * v;
      if (Math.abs(v) < 0.01) quiet++;
      count++;
    }
    const rms = Math.sqrt(sum / Math.max(1, count));
    const silence = quiet / Math.max(1, count);
    ctx.close();
    const longEnough = ms >= MIN_MS;
    const audible = rms > 0.008;
    const notMostlySilent = silence < 0.85;
    return { ms, rms, silence, ok: longEnough && audible && notMostlySilent };
  } catch (e) {
    return { ...base, ok: ms >= MIN_MS && ms <= MAX_MS + 1500 };
  }
}

/* Optional blurred photo: blur happens on the canvas before anything leaves. */
async function takeBlurredPhoto() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
    const video = document.createElement("video");
    video.srcObject = stream;
    video.muted = true;
    await video.play();
    await new Promise((r) => setTimeout(r, 700));
    const canvas = document.createElement("canvas");
    const w = 480;
    const h = Math.round((video.videoHeight || 640) / (video.videoWidth || 480) * w);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.filter = "blur(14px)";
    ctx.drawImage(video, 0, 0, w, h);
    stream.getTracks().forEach((tr) => tr.stop());
    const blob = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.7));
    if (blob) { photoBlob = blob; toast(t("verifPhotoDone")); refresh(); }
  } catch (e) {
    toast(t("verifPhotoDenied"));
  }
}

async function submit() {
  if (busy) return;
  const sb = await client();
  if (!sb) { toast(t("verifNeedsBackend")); return; }
  const { data: auth } = await sb.auth.getUser();
  const uid = auth && auth.user ? auth.user.id : null;
  if (!uid) { toast(t("verifNeedsSignIn")); return; }

  busy = true;
  refresh();
  try {
    const stamp = Date.now();
    const voicePath = `${uid}/voice-${stamp}.webm`;
    const up1 = await sb.storage.from("verification").upload(voicePath, voiceBlob, { contentType: voiceBlob.type || "audio/webm", upsert: true });
    if (up1.error) throw up1.error;

    let photoPath = null;
    if (photoBlob) {
      photoPath = `${uid}/photo-${stamp}.jpg`;
      const up2 = await sb.storage.from("verification").upload(photoPath, photoBlob, { contentType: "image/jpeg", upsert: true });
      if (up2.error) throw up2.error;
    }

    const note = analysis
      ? `len=${(analysis.ms / 1000).toFixed(1)}s rms=${analysis.rms.toFixed(3)} silence=${analysis.silence.toFixed(2)}`
      : null;

    const ins = await sb.from("verification_requests").insert({
      profile: uid,
      audio_path: voicePath,
      photo_path: photoPath,
      note,
      pledge: true
    });
    if (ins.error) throw ins.error;

    state.user.verifySubmitted = true;
    save();
    toast(t("verifSent"));
  } catch (e) {
    toast(e && e.message ? e.message : t("verifFailed"));
  } finally {
    busy = false;
    refresh();
  }
}

export function bind(root) {
  const rec = root.querySelector("#recBtn");
  if (rec) rec.addEventListener("click", () => {
    if (recorder && recorder.state === "recording") { recorder.stop(); return; }
    startRecording();
  });
  const photo = root.querySelector("#photoBtn");
  if (photo) photo.addEventListener("click", takeBlurredPhoto);
  const box = root.querySelector("#pledgeBox");
  if (box) box.addEventListener("change", () => { pledge = box.checked; refresh(); });
  const sub = root.querySelector("#verifSubmit");
  if (sub) sub.addEventListener("click", submit);
}
