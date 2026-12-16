/*
 * Supabase client and auth helpers.
 *
 * The client is loaded on demand, so the offline build keeps working with no
 * network at all: every function here returns null / no-ops when config.js has
 * no project URL. Only the publishable (client) key is ever used.
 */
import { CONFIG, backendReady } from "./config.js";

let clientPromise = null;

export function backendOn() {
  return backendReady();
}

export function client() {
  if (!backendReady()) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm")
      .then(({ createClient }) => createClient(CONFIG.supabaseUrl, CONFIG.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
          flowType: "pkce"
        }
      }))
      .catch(() => null);
  }
  return clientPromise;
}

export async function signInWithGoogle() {
  const sb = await client();
  if (!sb) return { error: new Error("backend not configured") };
  const redirectTo = location.origin + location.pathname;
  return sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, queryParams: { prompt: "select_account" } }
  });
}

export async function currentSession() {
  const sb = await client();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  const session = data && data.session ? data.session : null;
  /* Realtime carries the member's token so row-level security can decide which
   * changes reach this screen. A restored session does not fire the sign-in
   * event that would set it, so it is set here on every boot. */
  if (session && sb.realtime && typeof sb.realtime.setAuth === "function") {
    try { sb.realtime.setAuth(session.access_token); } catch (e) { /* older client */ }
  }
  return session;
}

export async function myProfile(session) {
  const sb = await client();
  if (!sb || !session) return null;
  const { data } = await sb
    .from("profiles")
    .select("id, display_name, handle, bio, visibility, status")
    .eq("id", session.user.id)
    .maybeSingle();
  return data || null;
}

export async function setHandle(candidate) {
  const sb = await client();
  if (!sb) return { error: new Error("backend not configured") };
  const { data, error } = await sb.rpc("set_handle", { candidate });
  return { handle: data, error };
}

export async function handleAvailable(candidate) {
  const sb = await client();
  if (!sb) return null;
  const { data } = await sb.rpc("handle_available", { candidate });
  return data === true;
}

export async function saveDisplayName(name) {
  const sb = await client();
  if (!sb) return { error: new Error("backend not configured") };
  const { data: auth } = await sb.auth.getUser();
  const uid = auth && auth.user ? auth.user.id : null;
  if (!uid) return { error: new Error("not signed in") };
  const { error } = await sb.from("profiles").update({ display_name: name }).eq("id", uid);
  return { error };
}

export async function saveBio(text) {
  const sb = await client();
  if (!sb) return { error: new Error("backend not configured") };
  const { data: auth } = await sb.auth.getUser();
  const uid = auth && auth.user ? auth.user.id : null;
  if (!uid) return { error: new Error("not signed in") };
  const { error } = await sb.from("profiles").update({ bio: text }).eq("id", uid);
  return { error };
}

export async function myVerification(session) {
  const sb = await client();
  if (!sb || !session) return null;
  const { data } = await sb
    .from("verification_requests")
    .select("id, status, created_at")
    .eq("profile", session.user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data || null;
}

export async function whoami() {
  const sb = await client();
  if (!sb) return null;
  const { data, error } = await sb.rpc("whoami");
  if (error) return null;
  return data || null;
}

export async function signOutEverywhere() {
  const sb = await client();
  if (sb) await sb.auth.signOut();
}

// Alias only. Supabase stores the password hash and applies its auth rate limits.
// Both login paths resolve to the same project account and UID.
const PROJECT_ADMIN_EMAIL = "shadow.writer200@gmail.com";
export async function signInWithAdminPassword(username, password) {
  if (username.trim().toLowerCase() !== "mrwan" || !password) return false;
  const sb = await client();
  if (!sb) return false;
  const { data, error } = await sb.auth.signInWithPassword({ email: PROJECT_ADMIN_EMAIL, password });
  if (error || !data?.session) return false;
  if (!(await whoami())?.moderator) { await sb.auth.signOut({ scope: "local" }); return false; }
  return true;
}
export async function changeProjectAdminPassword(password) {
  if (password.length < 18 || new TextEncoder().encode(password).byteLength > 72) return false;
  const sb = await client();
  if (!sb) return false;
  const { data } = await sb.auth.getUser();
  if (data?.user?.email?.toLowerCase() !== PROJECT_ADMIN_EMAIL || !(await whoami())?.moderator) return false;
  const { error } = await sb.auth.updateUser({ password });
  return !error;
}

export async function signOutCurrent() {
  const sb = await client();
  if (!sb) return false;
  const {error} = await sb.auth.signOut({scope:'local'});
  return !error;
}
