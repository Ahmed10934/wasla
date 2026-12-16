/*
 * Home feed data layer over Supabase.
 *
 * Posts, comments, likes, saves and reposts live in the database, so what one
 * member writes another member sees after a reload. Row-level security decides
 * who may read what; every write here is the signed-in member's own row.
 */
import { client, backendOn } from "./backend.js";

export function feedOn() {
  return backendOn();
}

const SIGNED_URL_TTL = 3600;

async function meId(sb) {
  const { data } = await sb.auth.getUser();
  return data && data.user ? data.user.id : null;
}

function groupByPost(result) {
  const map = new Map();
  for (const row of result.data || []) {
    if (!map.has(row.post)) map.set(row.post, []);
    map.get(row.post).push(row);
  }
  return map;
}

/* ---------- read ---------- */
export async function loadFeed() {
  const sb = await client();
  if (!sb) return { posts: [], error: new Error("offline") };
  const me = await meId(sb);

  const { data: rows, error } = await sb
    .from("posts")
    .select("id, author, body, media_path, media_type, audience, created_at")
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) return { posts: [], error };
  if (!rows || !rows.length) return { posts: [], me, error: null };

  const ids = rows.map((p) => p.id);
  const [comments, likes, saves, reposts] = await Promise.all([
    sb.from("comments").select("id, post, author, body, created_at").in("post", ids).order("created_at", { ascending: true }).limit(800),
    sb.from("post_likes").select("post, profile").in("post", ids),
    sb.from("post_saves").select("post, profile").in("post", ids),
    sb.from("post_reposts").select("post, profile").in("post", ids)
  ]);

  const people = new Set(rows.map((p) => p.author));
  for (const c of comments.data || []) people.add(c.author);
  const { data: profs } = await sb.from("profiles").select("id, display_name, handle").in("id", [...people]);
  const nameOf = new Map((profs || []).map((p) => [p.id, p.display_name]));
  const handleOf = new Map((profs || []).map((p) => [p.id, p.handle]));

  /* One signed-URL call for every picture on screen: the bucket is private, so
   * a member only gets a URL for media on a post they are allowed to read. */
  const paths = [...new Set(rows.filter((p) => p.media_path).map((p) => p.media_path))];
  const mediaUrl = new Map();
  if (paths.length) {
    const { data: signed } = await sb.storage.from("media").createSignedUrls(paths, SIGNED_URL_TTL);
    for (const s of signed || []) if (s && s.signedUrl) mediaUrl.set(s.path, s.signedUrl);
  }

  const cm = groupByPost(comments);
  const lm = groupByPost(likes);
  const sm = groupByPost(saves);
  const rm = groupByPost(reposts);

  const posts = rows.map((p) => {
    const postLikes = lm.get(p.id) || [];
    const src = p.media_path ? mediaUrl.get(p.media_path) : null;
    return {
      id: p.id,
      authorId: p.author,
      author: nameOf.get(p.author) || "",
      handle: handleOf.get(p.author) || "",
      lang: null,
      audience: p.audience,
      at: Date.parse(p.created_at),
      text: p.body || "",
      media: src ? { type: p.media_type || "image", src } : null,
      likes: postLikes.length,
      reposts: (rm.get(p.id) || []).length,
      liked: postLikes.some((r) => r.profile === me),
      saved: (sm.get(p.id) || []).some((r) => r.profile === me),
      reposted: (rm.get(p.id) || []).some((r) => r.profile === me),
      comments: (cm.get(p.id) || []).map((c) => ({
        id: c.id,
        authorId: c.author,
        author: nameOf.get(c.author) || "",
        text: c.body,
        at: Date.parse(c.created_at)
      })),
      db: true
    };
  });

  return { posts, me, error: null };
}

/* ---------- write ---------- */
async function blobFromSrc(src) {
  if (!src) return null;
  try {
    const res = await fetch(src);
    return await res.blob();
  } catch (e) {
    return null;
  }
}

export async function createPost({ text, media, audience }) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };

  let media_path = null;
  let media_type = null;
  if (media && media.src) {
    const blob = await blobFromSrc(media.src);
    if (!blob) return { error: new Error("media unreadable") };
    const ext = media.type === "video" ? "mp4" : "webp";
    media_path = me + "/" + Date.now() + "." + ext;
    const { error: uploadError } = await sb.storage
      .from("media")
      .upload(media_path, blob, { contentType: blob.type || (media.type === "video" ? "video/mp4" : "image/webp"), upsert: false });
    if (uploadError) return { error: uploadError };
    media_type = media.type === "video" ? "video" : "image";
  }

  const { data, error } = await sb
    .from("posts")
    .insert({ author: me, body: text || null, audience, media_path, media_type })
    .select("id")
    .single();
  return { data, error };
}

export async function removePost(postId) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const { error } = await sb.from("posts").delete().eq("id", postId);
  return { error };
}

export async function addComment(postId, body) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };
  const { data, error } = await sb
    .from("comments")
    .insert({ post: postId, author: me, body: body.slice(0, 240) })
    .select("id, post, author, body, created_at")
    .single();
  return { data, error };
}

async function toggleRow(table, postId, on) {
  const sb = await client();
  if (!sb) return { error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { error: new Error("not signed in") };
  if (on) {
    const { error } = await sb.from(table).insert({ post: postId, profile: me });
    return { error };
  }
  const { error } = await sb.from(table).delete().eq("post", postId).eq("profile", me);
  return { error };
}

export function setLike(postId, on) { return toggleRow("post_likes", postId, on); }
export function setSave(postId, on) { return toggleRow("post_saves", postId, on); }
export function setRepost(postId, on) { return toggleRow("post_reposts", postId, on); }

/* ---------- live ---------- */
/*
 * Realtime makes the feed refresh as soon as somebody else writes. A dropped
 * socket must not freeze the screen, so the view keeps polling as a fallback
 * and this only makes the update faster when it is working.
 */
export function watchFeed(onEvent, onStatus) {
  let channel = null;
  let cancelled = false;
  let sbRef = null;
  client().then((sb) => {
    if (!sb || cancelled) return;
    sbRef = sb;
    channel = sb.channel("feed");
    for (const table of ["posts", "comments", "post_likes", "post_saves", "post_reposts"]) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, () => onEvent());
    }
    channel.subscribe((status) => { if (onStatus) onStatus(status); });
  });
  return () => {
    cancelled = true;
    if (channel && sbRef) { try { sbRef.removeChannel(channel); } catch (e) { /* already gone */ } }
    channel = null;
  };
}
