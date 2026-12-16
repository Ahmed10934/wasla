/*
 * Last seen: one timestamp on the profile, written while the member is using
 * the app and read back wherever the profile is shown. Nothing clever, just a
 * plain update from the signed-in account.
 */
import { client, backendOn } from "./backend.js";

const WRITE_EVERY_MS = 55000;

let timer = null;
let lastWrite = 0;

export async function touchLastSeen(force) {
  if (!backendOn()) return false;
  const now = Date.now();
  if (!force && now - lastWrite < WRITE_EVERY_MS) return false;
  const sb = await client();
  if (!sb) return false;
  const { data } = await sb.auth.getUser();
  const me = data && data.user ? data.user.id : null;
  if (!me) return false;
  lastWrite = now;
  try {
    const { error } = await sb.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", me);
    return !error;
  } catch (e) {
    return false;   // offline: the next tick tries again
  }
}

export async function lastSeenOf(profileId) {
  if (!backendOn() || !profileId) return null;
  const sb = await client();
  if (!sb) return null;
  const { data } = await sb.from("profiles").select("last_seen_at").eq("id", profileId).maybeSingle();
  return data ? data.last_seen_at : null;
}

export function startLastSeen() {
  if (!backendOn() || timer) return;
  touchLastSeen(true);
  timer = setInterval(() => {
    if (!document.visibilityState || document.visibilityState === "visible") touchLastSeen();
  }, 60000);
  document.addEventListener("visibilitychange", () => {
    if (!document.visibilityState || document.visibilityState === "visible") touchLastSeen();
  });
}
