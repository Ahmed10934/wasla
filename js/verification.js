import { t } from './i18n.js';
import { esc, icon, toast, refresh } from './ui.js';
import { state, save } from './store.js';
import { client } from './backend.js';
import { MIN_MS, MAX_MS, SAMPLE_MS, rms, assessClip } from './voice-quality.js';

const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
const fmt = ms => (ms / 1000).toFixed(1) + 's';
let session = 0, mic = null, camera = null, facing = 'user';
let voiceBlob = null, photoBlob = null, photoDraft = null, photoUrl = '';
let analysis = null, problem = '', pledge = false, busy = false, opening = '';

function releaseMic(m) {
  clearInterval(m.timer);
  if (m.rec.state !== 'inactive') m.rec.stop();
  stopTracks(m.stream);
  m.ctx.close().catch(() => {});
}
function closeCamera() { stopTracks(camera); camera = null; }
function clearDraft() { if (photoUrl) URL.revokeObjectURL(photoUrl); photoUrl = ''; photoDraft = null; }
export function reset() {
  session++;
  const m = mic; mic = null;
  if (m) releaseMic(m);
  closeCamera(); clearDraft();
  voiceBlob = photoBlob = analysis = null;
  problem = opening = ''; pledge = busy = false; facing = 'user';
}

function blockedReason() {
  if (busy) return 'verifSending';
  if (opening || mic || camera || photoDraft) return 'verifFinishCapture';
  if (problem) return problem;
  if (!voiceBlob || !analysis?.ok) return analysis?.reason || 'verifNeedsClip';
  if (!pledge) return 'verifNeedsPledge';
  return '';
}
function button(id, label, cls = 'btn-outline') {
  return `<button type="button" class="btn btn-sm ${cls}" id="${id}">${esc(t(label))}</button>`;
}

export function cardHtml() {
  const reason = blockedReason();
  const pct = Math.min(100, Math.round((mic?.elapsed || analysis?.ms || 0) / MAX_MS * 100));
  return `<div class="card card-pad" style="margin-top:14px;">
    <div class="row" style="align-items:flex-start;gap:10px;">
      ${icon('mic', '')}<div class="grow"><strong>${esc(t('verifTitle'))}</strong>
      <p class="hint" style="margin-top:4px;">${esc(t('verifIntro'))}</p></div>
    </div>
    <p class="tiny" style="margin-top:10px;">${esc(t('verifStorageNote'))}</p>
    <div class="rec-bar" aria-hidden="true"><span id="recFill" style="width:${pct}%"></span></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:10px;">
      <button class="btn btn-sm ${mic ? 'btn-outline' : 'btn-primary'}" id="recBtn" type="button" ${opening || busy || camera || photoDraft ? 'disabled' : ''}>
        ${icon('mic','ic-sm')}<span>${esc(t(mic ? 'verifStop' : analysis || voiceBlob ? 'verifAgain' : 'verifStart'))}</span>
      </button>
      <span class="tiny" id="recStatus">${mic ? fmt(mic.elapsed) + ' / 10s' : analysis?.ok ? '✓ ' + esc(t('verifRecorded')) : esc(t('verifHint5to10'))}</span>
    </div>
    ${mic ? `<meter id="micLevel" value="0" min="0" max="0.15" aria-label="${esc(t('verifLoud'))}" style="width:100%;margin-top:6px;"></meter>` : ''}
    ${analysis ? `<p class="tiny" style="margin-top:8px;">${esc(`${t('verifLength')}: ${fmt(analysis.ms)} · ${t('verifLoud')}: ${Math.round(analysis.rms * 100)}% · ${t('verifSilence')}: ${Math.round(analysis.silence * 100)}%`)}</p>` : ''}
    <p class="tiny" style="margin-top:6px;">${esc(t('verifFilterNote'))}</p>
    <hr class="hr" />
    ${camera ? `<video id="verifCamera" muted playsinline autoplay style="width:100%;max-width:420px;max-height:320px;object-fit:contain;border-radius:12px;background:#171118;"></video>
      <p class="tiny">${esc(t(facing === 'user' ? 'verifFrontCamera' : 'verifBackCamera'))}</p>
      <div class="row" style="gap:8px;flex-wrap:wrap;">${button('verifCapture','verifCapture','btn-primary')}${button('verifFlip','verifFlip')}${button('verifCameraClose','cancel')}</div>` : ''}
    ${photoDraft ? `<img src="${esc(photoUrl)}" alt="${esc(t('verifPhoto'))}" style="display:block;width:100%;max-width:420px;max-height:320px;object-fit:contain;border-radius:12px;" />
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px;">${button('verifPhotoConfirm','verifPhotoConfirm','btn-primary')}${button('photoBtn','verifPhotoAgain')}${button('verifCameraClose','cancel')}</div>` : ''}
    ${!camera && !photoDraft ? `<div class="row" style="gap:8px;flex-wrap:wrap;">
      <button class="btn btn-sm btn-outline" id="photoBtn" type="button" ${busy || mic || opening ? 'disabled' : ''}>${icon('camera','ic-sm')}${esc(t(photoBlob ? 'verifPhotoAgain' : 'verifPhoto'))}</button>
      ${photoBlob ? `<span class="tiny">✓ ${esc(t('verifPhotoDone'))}</span>${button('photoRemove','delete')}` : ''}
      </div><p class="tiny" style="margin-top:6px;">${esc(t('verifPhotoHint'))}</p>` : ''}
    <label class="pledge" style="display:flex;gap:9px;align-items:flex-start;margin-top:14px;font-size:13px;">
      <input type="checkbox" id="pledgeBox" ${pledge ? 'checked' : ''} ${busy ? 'disabled' : ''}/><span>${esc(t('verifPledge'))}</span>
    </label>
    <p class="hint" id="verifReason" role="status" style="margin-top:10px;" ${reason ? '' : 'hidden'}>${reason ? esc(t(reason)) : ''}</p>
    <button class="btn btn-primary btn-block" id="verifSubmit" aria-describedby="verifReason" type="button" style="margin-top:8px;" ${reason ? 'disabled' : ''}>
      ${esc(t(busy ? 'verifSending' : 'verifSubmit'))}</button>
  </div>`;
}

async function startMic() {
  if (opening || busy || camera || photoDraft) return;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder || !Ctx) { problem = 'voiceUnsupported'; refresh(); return; }
  let stream, ctx;
  const generation = session;
  voiceBlob = analysis = null; problem = ''; opening = 'mic'; refresh();
  try {
    ctx = new Ctx();
    // Start from the same user gesture so Chromium/Safari allow the graph to run.
    const resumed = ctx.resume().then(() => true, () => false);
    const supported = navigator.mediaDevices.getSupportedConstraints?.() || {};
    const audio = Object.fromEntries(['echoCancellation','noiseSuppression','autoGainControl']
      .filter(key => supported[key]).map(key => [key,{ ideal: true }]));
    stream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
    if (generation !== session) return;
    if (!(await Promise.race([resumed, new Promise(resolve => setTimeout(() => resolve(false), 1500))])) || ctx.state !== 'running' || !stream.getAudioTracks().length) {
      problem = 'verifAudioUnavailable'; return;
    }
    const source = ctx.createMediaStreamSource(stream);
    const raw = ctx.createAnalyser(), speech = ctx.createAnalyser();
    raw.fftSize = speech.fftSize = 2048;
    const low = ctx.createBiquadFilter(); low.type = 'highpass'; low.frequency.value = 150;
    const high = ctx.createBiquadFilter(); high.type = 'lowpass'; high.frequency.value = 3200;
    source.connect(raw); source.connect(low); low.connect(high); high.connect(speech);
    const mute = ctx.createGain(); mute.gain.value = 0;
    raw.connect(mute); speech.connect(mute); mute.connect(ctx.destination);
    const rawData = new Float32Array(raw.fftSize), bandData = new Float32Array(speech.fftSize);
    const mimeType = ['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus']
      .find(type => MediaRecorder.isTypeSupported?.(type));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const m = { rec, ctx, stream, timer: null, start: performance.now(), elapsed: 0, ended: 0, frames: [], chunks: [] };
    rec.ondataavailable = e => { if (e.data?.size) m.chunks.push(e.data); };
    rec.onerror = () => { if (mic === m) problem = 'verifAudioUnavailable'; finishMic(m); };
    rec.onstop = () => {
      if (mic !== m || generation !== session) return;
      mic = null; releaseMic(m);
      const time = Math.round(Math.min(MAX_MS, (m.ended || performance.now()) - m.start));
      analysis = assessClip(time, m.frames);
      const candidate = new Blob(m.chunks, { type: m.chunks[0]?.type || rec.mimeType });
      if (!candidate.size) problem = 'verifAudioUnavailable';
      voiceBlob = candidate.size && analysis.ok && !problem ? candidate : null;
      refresh();
    };
    rec.start();
    mic = m;
    m.timer = setInterval(() => {
      m.elapsed = Math.min(MAX_MS, performance.now() - m.start);
      raw.getFloatTimeDomainData(rawData); speech.getFloatTimeDomainData(bandData);
      const level = rms(rawData), band = rms(bandData);
      m.frames.push({ level, band });
      const bar = document.querySelector('#recFill'), label = document.querySelector('#recStatus'), meter = document.querySelector('#micLevel');
      if (bar) bar.style.width = `${100 * m.elapsed / MAX_MS}%`;
      if (label) label.textContent = `${fmt(m.elapsed)} / 10s`;
      if (meter) meter.value = level;
      if (m.elapsed >= MAX_MS) finishMic(m);
    }, SAMPLE_MS);
  } catch (e) {
    if (generation === session) problem = e?.name === 'NotAllowedError' ? 'voiceDenied' : 'verifAudioUnavailable';
  } finally {
    if (mic?.stream !== stream) { stopTracks(stream); ctx?.close().catch(() => {}); }
    if (generation === session) { opening = ''; refresh(); }
  }
}
function finishMic(m) {
  if (!m || mic !== m || m.rec.state === 'inactive') return;
  m.ended = performance.now(); clearInterval(m.timer); m.rec.stop();
}

async function openCamera(nextFacing = facing) {
  if (mic || busy || opening) return;
  closeCamera(); clearDraft(); facing = nextFacing;
  const generation = session; opening = 'cam'; refresh();
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 640 } }, audio: false });
    if (generation !== session) { stopTracks(stream); return; }
    camera = stream;
    facing = camera.getVideoTracks()[0]?.getSettings?.().facingMode || facing;
  } catch { if (generation === session) toast(t('verifPhotoDenied')); }
  finally { if (generation === session) { opening = ''; refresh(); } }
}
async function capturePhoto() {
  const video = document.querySelector('#verifCamera');
  if (!video?.videoWidth || !video.videoHeight || video.readyState < 2) { toast(t('verifCameraStarting')); return; }
  const generation = session;
  try {
    const small = document.createElement('canvas'), blurred = document.createElement('canvas');
    blurred.width = 360; blurred.height = Math.round(360 * video.videoHeight / video.videoWidth);
    small.width = 24; small.height = Math.max(1, Math.round(24 * video.videoHeight / video.videoWidth));
    small.getContext('2d').drawImage(video, 0, 0, small.width, small.height);
    // Downsample first. Even browsers without CanvasRenderingContext2D.filter never encode a raw frame.
    const ctx = blurred.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(small, 0, 0, blurred.width, blurred.height);
    closeCamera(); opening = 'photo'; refresh();
    const result = await new Promise(resolve => blurred.toBlob(resolve, 'image/jpeg', 0.72));
    if (!result) throw new Error('photo encoding failed');
    if (generation === session) { photoDraft = result; photoUrl = URL.createObjectURL(photoDraft); }
  } catch { if (generation === session) toast(t('verifPhotoDenied')); }
  finally { if (generation === session) { opening = ''; refresh(); } }
}

async function submit() {
  if (blockedReason()) return;
  const audio = voiceBlob, photo = photoBlob, measures = analysis;
  const generation = session;
  busy = true; refresh();
  try {
    const sb = await client();
    if (!sb) { toast(t('verifNeedsBackend')); return; }
    const { data: auth } = await sb.auth.getUser();
    if (!auth?.user?.id) { toast(t('verifNeedsSignIn')); return; }
    if (session !== generation) return;
    const uid = auth.user.id, stamp = Date.now();
    const mime = audio.type.split(';')[0];
    const extension = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg' }[mime];
    if (!extension) { toast(t('verifAudioUnavailable')); return; }
    const voicePath = `${uid}/voice-${stamp}.${extension}`, photoPath = photo ? `${uid}/photo-${stamp}.jpg` : null;
    const bucket = sb.storage.from('verification');
    const { error: soundError } = await bucket.upload(voicePath, audio, { contentType: mime, upsert: false });
    if (soundError) throw soundError;
    if (photo) {
      const { error } = await bucket.upload(photoPath, photo, { contentType: 'image/jpeg', upsert: false });
      if (error) throw error;
    }
    const note = `len=${fmt(measures.ms)} rms=${measures.rms.toFixed(3)} silence=${measures.silence.toFixed(2)}`;
    const { error } = await sb.from('verification_requests').insert({ profile: uid, audio_path: voicePath, photo_path: photoPath, note, pledge: true });
    if (error) throw error;
    if (session === generation) {
      state.user.verifySubmitted = true;
      save(); reset(); toast(t('verifSent')); refresh();
    }
  } catch { if (session === generation) toast(t('verifFailed')); }
  finally { if (session === generation) { busy = false; refresh(); } }
}

export function bind(root) {
  const click = (selector, fn) => root.querySelector(selector)?.addEventListener('click', fn);
  click('#recBtn', () => mic ? finishMic(mic) : startMic());
  click('#photoBtn', () => openCamera());
  click('#verifFlip', () => openCamera(facing === 'user' ? 'environment' : 'user'));
  click('#verifCapture', capturePhoto);
  click('#verifCameraClose', () => { closeCamera(); clearDraft(); refresh(); });
  click('#verifPhotoConfirm', () => { photoBlob = photoDraft; clearDraft(); refresh(); });
  click('#photoRemove', () => { if (!busy) { photoBlob = null; refresh(); } });
  root.querySelector('#pledgeBox')?.addEventListener('change', event => { pledge = event.target.checked; refresh(); });
  click('#verifSubmit', submit);
  const video = root.querySelector('#verifCamera');
  if (video && camera) { video.srcObject = camera; video.play().catch(() => {}); }
}
