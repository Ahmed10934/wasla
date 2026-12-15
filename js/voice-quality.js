// A local quality gate, not biometric or identity verification.
export const MIN_MS = 5000;
export const MAX_MS = 10000;
export const SAMPLE_MS = 50;

export function rms(samples) {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

export function assessClip(ms, frames) {
  const result = { ms, rms: 0, silence: 1, ok: false, reason: 'verifNoSpeech' };
  if (ms < MIN_MS) return { ...result, reason: 'verifTooShortOnly' };
  if (frames.length < Math.floor(ms / SAMPLE_MS * 0.6)) return { ...result, reason: 'verifAudioUnavailable' };
  const levels = frames.map(f => f.level).sort((a, b) => a - b);
  const low = levels[Math.floor(levels.length * 0.2)];
  const peak = levels[Math.floor(levels.length * 0.9)];
  const threshold = Math.max(0.009, Math.min(low * 2.1, 0.023));
  const silentCount = levels.filter(level => level < 0.009).length;
  result.rms = Math.sqrt(levels.reduce((sum, level) => sum + level * level, 0) / levels.length);
  result.silence = silentCount / levels.length;
  if (peak < 0.014) return { ...result, reason: 'verifTooQuiet' };
  let run = 0, speechFrames = 0;
  const flush = () => { if (run >= 3) speechFrames += run; run = 0; };
  for (const frame of frames) {
    if (frame.level >= threshold && frame.band / frame.level >= 0.35) run++;
    else flush();
  }
  flush();
  if (speechFrames < 28 || peak < low * 1.65) return result;
  return { ...result, ok: true, reason: null };
}
