/*
 * Direct messages: the data layer over Supabase.
 *
 * Everything here is member-scoped. Row-level security on `messages` and
 * `conversations` decides who can read a thread; the two RPCs
 * (start_member_conversation, hide_conversation) are the only writes that
 * create state, and both refuse anyone who is not in the conversation.
 */
import { client, backendOn } from "./backend.js";

export function messagingOn() {
  return backendOn();
}

export async function inbox() {
  const sb = await client();
  if (!sb) return { data: [], error: new Error("offline") };
  const { data, error } = await sb.rpc("member_inbox");
  return { data: data || [], error };
}

export async function thread(conversationId) {
  const sb = await client();
  if (!sb) return { data: [], error: new Error("offline") };
  const { data, error } = await sb
    .from("messages")
    .select("id, sender, body, created_at")
    .eq("conversation", conversationId)
    .order("created_at", { ascending: true })
    .limit(300);
  return { data: data || [], error };
}

export async function sendMessage(conversationId, body) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const { data: auth } = await sb.auth.getUser();
  const sender = auth && auth.user ? auth.user.id : null;
  if (!sender) return { error: new Error("not signed in") };
  const { data, error } = await sb
    .from("messages")
    .insert({ conversation: conversationId, sender, body })
    .select("id, sender, body, created_at")
    .single();
  return { data, error };
}

export async function startConversation(otherId) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const { data, error } = await sb.rpc("start_member_conversation", { other: otherId });
  return { data, error };
}

export async function hideConversation(conversationId) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const { error } = await sb.rpc("hide_conversation", { thread: conversationId });
  return { error };
}

export async function searchMembers(term) {
  const sb = await client();
  if (!sb) return { data: [], error: new Error("offline") };
  const needle = String(term || "").trim();
  let q = sb.from("profiles").select("id, display_name, handle").eq("status", "active").limit(30);
  if (needle) q = q.or(`display_name.ilike.%${needle}%,handle.ilike.%${needle}%`);
  const { data, error } = await q;
  return { data: data || [], error };
}

/* How long messages last in a new conversation. One value, change it here only. */
export const DEFAULT_RETENTION = "90d";
export const RETENTION_MODES = ["off", "24h", "7d", "90d", "after_seen"];

export async function threadRetention(conversationId) {
  const sb = await client();
  if (!sb) return { data: DEFAULT_RETENTION, error: new Error("offline") };
  const { data, error } = await sb.rpc("thread_retention", { thread: conversationId });
  return { data: error ? DEFAULT_RETENTION : data, error };
}

export async function setRetention(conversationId, mode) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const { data, error } = await sb.rpc("set_conversation_retention", { thread: conversationId, mode });
  return { data, error };
}

export async function markRead(conversationId) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const { error } = await sb.rpc("mark_thread_read", { thread: conversationId });
  return { error };
}

/*
 * Live updates for one thread. Realtime is available on this project, but a
 * connection can drop, so the screen keeps polling as a fallback and this only
 * makes delivery faster when it is working.
 */
export function watchThread(conversationId, onEvent, onStatus) {
  let channel = null;
  let cancelled = false;
  let sbRef = null;
  client().then((sb) => {
    if (!sb || cancelled) return;
    sbRef = sb;
    channel = sb.channel("thread-" + conversationId)
      .on("postgres_changes",
          { event: "*", schema: "public", table: "messages", filter: "conversation=eq." + conversationId },
          () => onEvent())
      .subscribe((status) => { if (onStatus) onStatus(status); });
  });
  return () => {
    cancelled = true;
    if (channel && sbRef) { try { sbRef.removeChannel(channel); } catch (e) { /* already gone */ } }
    channel = null;
  };
}
