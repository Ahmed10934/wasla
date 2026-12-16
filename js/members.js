/*
 * Member profiles: who somebody is, what they posted, who follows them, and the
 * follow edge between them and the signed-in account. Counts come from the
 * member_stats RPC because the follows table is readable only for your own edges.
 */
import { client, backendOn } from "./backend.js";

export function membersOn() {
  return backendOn();
}

async function meId(sb) {
  const { data } = await sb.auth.getUser();
  return data && data.user ? data.user.id : null;
}

export async function memberProfile(id) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);

  const { data: profile, error } = await sb
    .from("profiles")
    .select("id, display_name, handle, bio, visibility")
    .eq("id", id)
    .maybeSingle();
  if (error) return { error };
  if (!profile) return { error: new Error("not found") };

  const { data: stats } = await sb.rpc("member_stats", { target: id });
  const row = (stats && stats[0]) || {};
  const counts = {
    followers: Number(row.followers || 0),
    following: Number(row.following || 0),
    posts: Number(row.posts || 0)
  };

  let edge = null;
  if (me && me !== id) {
    const { data: f } = await sb.from("follows").select("state").eq("follower", me).eq("followee", id).maybeSingle();
    edge = f ? f.state : null;
  }

  return { profile, counts, edge, me, error: null };
}

export async function memberPosts(id) {
  const sb = await client();
  if (!sb) return { posts: [], error: new Error("offline") };
  const { data: rows, error } = await sb
    .from("posts")
    .select("id, body, media_path, media_type, created_at")
    .eq("author", id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) return { posts: [], error };

  const paths = [...new Set((rows || []).filter((p) => p.media_path).map((p) => p.media_path))];
  const urls = new Map();
  if (paths.length) {
    const { data: signed } = await sb.storage.from("media").createSignedUrls(paths, 3600);
    for (const s of signed || []) if (s && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return {
    posts: (rows || []).map((p) => ({
      id: p.id,
      text: p.body || "",
      at: Date.parse(p.created_at),
      media: p.media_path && urls.get(p.media_path) ? { type: p.media_type || "image", src: urls.get(p.media_path) } : null
    })),
    error: null
  };
}

export async function memberFollows(id, kind) {
  const sb = await client();
  if (!sb) return { people: [], error: new Error("offline") };
  const { data, error } = await sb.rpc("member_follows", { target: id, kind });
  return { people: data || [], error };
}

export async function follow(id, autoAccept) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };
  const { error } = await sb.from("follows").insert({ follower: me, followee: id, state: autoAccept ? "accepted" : "pending" });
  return { error };
}

export async function unfollow(id) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };
  const { error } = await sb.from("follows").delete().eq("follower", me).eq("followee", id);
  return { error };
}

export async function pendingRequests() {
  const sb = await client();
  if (!sb) return { requests: [], error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { requests: [], error: new Error("not signed in") };
  const { data, error } = await sb
    .from("follows")
    .select("follower, created_at, profiles!follows_follower_fkey(id, display_name, handle)")
    .eq("followee", me)
    .eq("state", "pending")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return { requests: [], error };
  return {
    requests: (data || []).map((r) => ({
      id: r.follower,
      name: (r.profiles && r.profiles.display_name) || "",
      handle: (r.profiles && r.profiles.handle) || "",
      at: Date.parse(r.created_at)
    })),
    error: null
  };
}

export async function respondRequest(followerId, accept) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };
  if (accept) {
    const { error } = await sb.from("follows").update({ state: "accepted" }).eq("follower", followerId).eq("followee", me);
    return { error };
  }
  const { error } = await sb.from("follows").delete().eq("follower", followerId).eq("followee", me);
  return { error };
}

/* ---------- blocking ---------- */
export async function blockMember(id) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };
  const { error } = await sb.from("blocks").insert({ blocker: me, blocked: id });
  return { error };
}

export async function unblockMember(id) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };
  const { error } = await sb.from("blocks").delete().eq("blocker", me).eq("blocked", id);
  return { error };
}

export async function blockedMembers() {
  const sb = await client();
  if (!sb) return { people: [], error: new Error("offline") };
  /* the names come from a security definer function, because a blocked account
     is no longer readable through the profiles table */
  const { data, error } = await sb.rpc("my_blocked");
  if (error) return { people: [], error };
  return {
    people: (data || []).map((r) => ({ id: r.id, name: r.display_name || "", handle: r.handle || "" })),
    error: null
  };
}

export async function isBlockedByMe(id) {
  const sb = await client();
  if (!sb) return false;
  const me = await meId(sb);
  if (!me) return false;
  const { data } = await sb.from("blocks").select("blocked").eq("blocker", me).eq("blocked", id).maybeSingle();
  return Boolean(data);
}
