/*
 * Application state and the visibility model.
 *
 * VISIBILITY (mirrored 1:1 in supabase/schema.sql, enforced there by row-level security):
 *   account private  -> only accepted followers can read the profile and its posts
 *   account public   -> any approved member can read the profile and posts marked "public"
 *   post "public"    -> any approved member
 *   post "followers" -> accepted followers only
 *   post "private"   -> the author only (never leaves the device in the local build)
 * A new account is PRIVATE. Nothing in this file promotes an account by default.
 */
import { uid } from "./ui.js";

export const STORE_KEY = "wasla.v2";
export const AUDIENCES = ["followers", "public", "private"];
export const AUD_KEY = { public: "audPublic", followers: "audFollowers", private: "audPrivate" };

export function freshState() {
  return {
    v: 2,
    lang: null,
    theme: "system",
    accent: "rose",
    user: { name: "", handle: "", bio: "", status: "guest", method: null, voice: false, moderator: false },
    privacy: { accountType: "private", hideFollowing: false },
    posts: [],
    stories: [],
    seen: [],
    chats: { self: [], friend: [] },
    ai: [],
    feedback: [],
    queue: [],
    seeded: false
  };
}

export const state = freshState();

/* The old feed attached its delegated listeners on every render, so one comment
 * submit could run once per accumulated listener and write the same comment many
 * times. Collapse exact duplicates (same author, same text), keeping the first. */
function dedupeComments(posts) {
  for (const post of posts || []) {
    if (!Array.isArray(post.comments)) continue;
    const seen = new Set();
    post.comments = post.comments.filter((c) => {
      const key = String(c.author) + "\u0000" + String(c.text);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
}

export function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.v === 2) { Object.assign(state, parsed); dedupeComments(state.posts); }
  } catch (e) {
    /* storage unavailable: run in memory for this session */
  }
}

export function save() {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* ignore quota/private mode */ }
}

export function reset() {
  Object.assign(state, freshState());
  try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
}

/* ---------- visibility ---------- */
export function canSee(post, viewerName) {
  const audience = post.audience || "followers";
  if (post.author === viewerName) return true;
  if (audience === "private") return false;
  if (audience === "followers") return false; // no follower graph in the local build
  return state.privacy.accountType === "public";
}

export function visiblePosts() {
  return state.posts.filter((p) => canSee(p, state.user.name));
}

export function isSignedIn() { return Boolean(state.user.name); }

/* ---------- auth ---------- */
export function startVerification(name, method) {
  state.user.name = name;
  state.user.method = method;
  state.user.status = "pending";
  state.queue.unshift({ id: uid("req"), name, method, at: Date.now() });
  save();
}

export function approveRequest(id) {
  const req = state.queue.find((q) => q.id === id);
  state.queue = state.queue.filter((q) => q.id !== id);
  if (req && req.name === state.user.name) state.user.status = "active";
  save();
  return Boolean(req);
}

export function rejectRequest(id) {
  const req = state.queue.find((q) => q.id === id);
  state.queue = state.queue.filter((q) => q.id !== id);
  if (req && req.name === state.user.name) state.user.status = "rejected";
  save();
  return Boolean(req);
}

export function signOut() {
  state.user = { name: "", status: "guest", method: null, voice: false };
  save();
}

/* ---------- posts ---------- */
export function addPost({ text, media, audience }) {
  const post = {
    id: uid("p"),
    author: state.user.name,
    lang: state.lang,
    audience: AUDIENCES.includes(audience) ? audience : "followers",
    at: Date.now(),
    text: text || "",
    media: media || null,
    likes: 0, liked: false, saved: false, reposted: false, comments: []
  };
  state.posts.unshift(post);
  save();
  return post;
}

export function findPost(id) { return state.posts.find((p) => p.id === id); }

export function togglePostFlag(id, flag) {
  const post = findPost(id);
  if (!post) return;
  post[flag] = !post[flag];
  if (flag === "liked") post.likes += post.liked ? 1 : -1;
  save();
}

export function addComment(id, text) {
  const post = findPost(id);
  if (!post || !text.trim()) return;
  post.comments.push({ id: uid("c"), author: state.user.name, text: text.trim(), at: Date.now() });
  save();
}

export function deletePost(id) {
  state.posts = state.posts.filter((p) => p.id !== id);
  save();
}

export function myPostCount() {
  return state.posts.filter((p) => p.author === state.user.name).length;
}

/* ---------- stories ---------- */
export function addStory(text) {
  if (!text.trim()) return;
  state.stories.unshift({ id: uid("s"), author: state.user.name, lang: state.lang, text: text.trim(), grad: ["#F7C6D6", "#B02A5B"] });
  save();
}

export function markStorySeen(id) {
  if (!state.seen.includes(id)) { state.seen.push(id); save(); }
}

/* ---------- messages ---------- */
export function sendMessage(thread, text) {
  if (!text.trim()) return;
  state.chats[thread].push({ id: uid("m"), who: "me", text: text.trim(), at: Date.now() });
  save();
}

export function pushAI(msg) {
  state.ai.push(msg);
  save();
}

/* ---------- settings ---------- */
export function setAccountType(type) {
  state.privacy.accountType = type === "public" ? "public" : "private";
  save();
}

export function setHideFollowing(value) {
  state.privacy.hideFollowing = Boolean(value);
  save();
}

export function addFeedback(rating, text) {
  state.feedback.push({ id: uid("fb"), rating, text: text.trim(), at: Date.now(), lang: state.lang });
  save();
}
