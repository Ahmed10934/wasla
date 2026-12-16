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
export async function followingIds() {
  const sb = await client();
  if (!sb) return [];
  const me = await meId(sb);
  if (!me) return [];
  const { data } = await sb.from("follows").select("followee").eq("follower", me).eq("state", "accepted");
  return (data || []).map((r) => r.followee);
}

export async function loadFeed(scope) {
  const sb = await client();
  if (!sb) return { posts: [], error: new Error("offline") };
  const me = await meId(sb);

  let query = sb
    .from("posts")
    .select("id, author, body, media_path, media_type, audience, created_at")
    .order("created_at", { ascending: false })
    .limit(60);
  if (scope === "following") {
    const ids = await followingIds();
    if (!ids.length) return { posts: [], me, error: null, empty: "following" };
    query = query.in("author", ids);
  }
  const { data: rows, error } = await query;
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
  client().then(async (sb) => {
    if (!sb || cancelled) return;
    sbRef = sb;
    try {
      const { data } = await sb.auth.getSession();
      if (data && data.session && sb.realtime && sb.realtime.setAuth) sb.realtime.setAuth(data.session.access_token);
    } catch (e) { /* older client */ }
    if (cancelled) return;
    channel = sb.channel("feed-" + Date.now());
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

/* ---------- search: accounts and hashtags ---------- */
export async function searchAll(term) {
  const sb = await client();
  if (!sb) return { accounts: [], posts: [], error: new Error("offline") };
  const raw = String(term || "").trim();
  if (!raw) return { accounts: [], posts: [], error: null };
  const me = await meId(sb);
  const clean = raw.replace(/^#/, "");

  const { data: accounts } = await sb
    .from("profiles")
    .select("id, display_name, handle, bio, visibility")
    .or(`display_name.ilike.%${clean}%,handle.ilike.%${clean}%`)
    .limit(20);

  const { data: rows } = await sb
    .from("posts")
    .select("id, author, body, media_path, media_type, audience, created_at")
    .ilike("body", `%${clean}%`)
    .order("created_at", { ascending: false })
    .limit(30);

  const authorIds = [...new Set((rows || []).map((p) => p.author))];
  const { data: profs } = authorIds.length
    ? await sb.from("profiles").select("id, display_name, handle").in("id", authorIds)
    : { data: [] };
  const nameOf = new Map((profs || []).map((p) => [p.id, p.display_name]));

  const posts = (rows || []).map((p) => ({
    id: p.id,
    authorId: p.author,
    author: nameOf.get(p.author) || "",
    lang: null,
    audience: p.audience,
    at: Date.parse(p.created_at),
    text: p.body || "",
    media: null,
    likes: 0, reposts: 0, liked: false, saved: false, reposted: false, comments: [],
    db: true
  }));

  const tags = new Set();
  for (const p of posts) {
    for (const m of (p.text || "").match(/#[\p{L}\p{N}_]+/gu) || []) tags.add(m.slice(1));
  }

  return { accounts: accounts || [], posts, tags: [...tags], me, error: null };
}

/* ---------- notifications, read from the rows that already exist ---------- */
export async function loadActivity() {
  const sb = await client();
  if (!sb) return { items: [], error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { items: [], error: new Error("not signed in") };

  const { data: mine } = await sb.from("posts").select("id").eq("author", me).limit(60);
  const ids = (mine || []).map((p) => p.id);

  const [likes, comments, follows] = await Promise.all([
    ids.length ? sb.from("post_likes").select("post, profile, created_at").in("post", ids).order("created_at", { ascending: false }).limit(40) : { data: [] },
    ids.length ? sb.from("comments").select("post, author, body, created_at").in("post", ids).order("created_at", { ascending: false }).limit(40) : { data: [] },
    sb.from("follows").select("follower, state, created_at").eq("followee", me).order("created_at", { ascending: false }).limit(40)
  ]);

  const people = new Set();
  for (const r of likes.data || []) people.add(r.profile);
  for (const r of comments.data || []) people.add(r.author);
  for (const r of follows.data || []) people.add(r.follower);
  const { data: profs } = people.size
    ? await sb.from("profiles").select("id, display_name, handle").in("id", [...people])
    : { data: [] };
  const nameOf = new Map((profs || []).map((p) => [p.id, p.display_name]));

  const items = [];
  for (const r of likes.data || []) {
    if (r.profile === me) continue;
    items.push({ kind: "like", id: r.profile, name: nameOf.get(r.profile) || "", at: Date.parse(r.created_at), post: r.post });
  }
  for (const r of comments.data || []) {
    if (r.author === me) continue;
    items.push({ kind: "comment", id: r.author, name: nameOf.get(r.author) || "", at: Date.parse(r.created_at), post: r.post, text: r.body });
  }
  for (const r of follows.data || []) {
    items.push({ kind: "follow", id: r.follower, name: nameOf.get(r.follower) || "", at: Date.parse(r.created_at), state: r.state });
  }
  items.sort((a, b) => b.at - a.at);
  return { items: items.slice(0, 60), error: null };
}

/* ---------- one post, and the posts I marked ---------- */
async function signPaths(sb, rows) {
  const paths = [...new Set((rows || []).filter((p) => p.media_path).map((p) => p.media_path))];
  const urls = new Map();
  if (paths.length) {
    const { data: signed } = await sb.storage.from("media").createSignedUrls(paths, SIGNED_URL_TTL);
    for (const s of signed || []) if (s && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return urls;
}

export async function loadPost(id) {
  const sb = await client();
  if (!sb) return { post: null, error: new Error("offline") };
  const me = await meId(sb);
  const { data: row, error } = await sb
    .from("posts")
    .select("id, author, body, media_path, media_type, audience, created_at")
    .eq("id", id)
    .maybeSingle();
  if (error) return { post: null, error };
  if (!row) return { post: null, error: new Error("not found") };

  const [comments, likes, saves, reposts] = await Promise.all([
    sb.from("comments").select("id, author, body, created_at").eq("post", id).order("created_at", { ascending: true }).limit(300),
    sb.from("post_likes").select("profile").eq("post", id),
    sb.from("post_saves").select("profile").eq("post", id),
    sb.from("post_reposts").select("profile").eq("post", id)
  ]);

  const people = new Set([row.author]);
  for (const c of comments.data || []) people.add(c.author);
  const { data: profs } = await sb.from("profiles").select("id, display_name, handle").in("id", [...people]);
  const nameOf = new Map((profs || []).map((p) => [p.id, p.display_name]));
  const handleOf = new Map((profs || []).map((p) => [p.id, p.handle]));
  const urls = await signPaths(sb, [row]);
  const src = row.media_path ? urls.get(row.media_path) : null;
  const likeRows = likes.data || [];

  return {
    post: {
      id: row.id,
      authorId: row.author,
      author: nameOf.get(row.author) || "",
      handle: handleOf.get(row.author) || "",
      lang: null,
      audience: row.audience,
      at: Date.parse(row.created_at),
      text: row.body || "",
      media: src ? { type: row.media_type || "image", src } : null,
      likes: likeRows.length,
      reposts: (reposts.data || []).length,
      liked: likeRows.some((r) => r.profile === me),
      saved: (saves.data || []).some((r) => r.profile === me),
      reposted: (reposts.data || []).some((r) => r.profile === me),
      comments: (comments.data || []).map((c) => ({
        id: c.id,
        authorId: c.author,
        author: nameOf.get(c.author) || "",
        handle: handleOf.get(c.author) || "",
        text: c.body,
        at: Date.parse(c.created_at)
      })),
      db: true
    },
    me,
    error: null
  };
}

export async function markedPosts(kind) {
  const sb = await client();
  if (!sb) return { posts: [], error: new Error("offline") };
  const me = await meId(sb);
  if (!me) return { posts: [], error: new Error("not signed in") };
  const table = kind === "liked" ? "post_likes" : "post_saves";
  const { data: marks, error } = await sb.from(table).select("post, created_at").eq("profile", me).order("created_at", { ascending: false }).limit(60);
  if (error) return { posts: [], error };
  const ids = (marks || []).map((m) => m.post);
  if (!ids.length) return { posts: [], error: null };
  const { data: rows } = await sb.from("posts").select("id, body, media_path, media_type, created_at").in("id", ids);
  const urls = await signPaths(sb, rows || []);
  const byId = new Map((rows || []).map((r) => [r.id, r]));
  const posts = ids.map((id) => byId.get(id)).filter(Boolean).map((r) => ({
    id: r.id,
    text: r.body || "",
    at: Date.parse(r.created_at),
    media: r.media_path && urls.get(r.media_path) ? { type: r.media_type || "image", src: urls.get(r.media_path) } : null
  }));
  return { posts, error: null };
}

export async function memberByHandle(handle) {
  const sb = await client();
  if (!sb || !handle) return null;
  const { data } = await sb.from("profiles").select("id").eq("handle", String(handle).replace(/^@/, "")).maybeSingle();
  return data ? data.id : null;
}

/* Activity updates live: a like, comment or follow aimed at me wakes the screen. */
export function watchActivity(onEvent, onStatus) {
  let channel = null;
  let cancelled = false;
  let sbRef = null;
  client().then(async (sb) => {
    if (!sb || cancelled) return;
    sbRef = sb;
    /* the socket needs the member's token before the channel subscribes, or
       row-level security drops every change on the way out */
    try {
      const { data } = await sb.auth.getSession();
      if (data && data.session && sb.realtime && sb.realtime.setAuth) sb.realtime.setAuth(data.session.access_token);
    } catch (e) { /* older client */ }
    if (cancelled) return;
    channel = sb.channel("activity-" + Date.now());
    for (const table of ["post_likes", "comments", "follows"]) {
      channel = channel.on("postgres_changes", { event: "*", schema: "public", table }, () => onEvent());
    }
    channel.subscribe((status) => { if (onStatus) onStatus(status); });
  });
  return () => {
    cancelled = true;
    if (channel && sbRef) { try { sbRef.removeChannel(channel); } catch (e) { /* gone */ } }
    channel = null;
  };
}
