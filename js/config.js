/*
 * Runtime configuration.
 * Leave these empty for the local build: the app then keeps everything on the
 * device and never talks to a server. Fill both values to switch the client to
 * Supabase (see BACKEND-PLAN.md).
 */
export const APP_VERSION = "2.0.0";

export const CONFIG = {
  supabaseUrl: "https://uguqrafpgbnccctcjoco.supabase.co",
  supabaseAnonKey: "sb_publishable_pfhRwN8oLIqXwOJnqQZUYA_1o3q72VN", // publishable (client) key — safe in a browser, guarded by RLS. Never the secret/service key.
  aiEndpoint: "https://uguqrafpgbnccctcjoco.supabase.co/functions/v1/ai-chat",
  notifyEndpoint: "https://uguqrafpgbnccctcjoco.supabase.co/functions/v1/notify-report",
  mediaBucket: "media",     // private bucket, signed URLs only
  signedUrlTtlSeconds: 60,
  maxUploadBytes: 2 * 1024 * 1024
};

export function backendReady() {
  return Boolean(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
}
