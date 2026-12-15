/*
 * Daily keep-alive for the free Supabase project.
 *
 * Supabase pauses free projects after about a week with too few database
 * queries, and their own docs say a few requests a day are enough to stay
 * awake. Vercel Hobby allows one cron run per day, which is what this uses.
 * The key below is the publishable (client) key that already ships in
 * js/config.js; it is guarded by row-level security.
 */
const SUPABASE_URL = "https://uguqrafpgbnccctcjoco.supabase.co";
const PUBLISHABLE_KEY = "sb_publishable_pfhRwN8oLIqXwOJnqQZUYA_1o3q72VN";

export default async function handler(req, res) {
  const target = `${SUPABASE_URL}/rest/v1/profiles?select=id&limit=1`;
  try {
    const r = await fetch(target, {
      headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLISHABLE_KEY}` }
    });
    res.status(200).json({ ok: r.ok, status: r.status });
  } catch (error) {
    res.status(502).json({ ok: false, error: String(error && error.message) });
  }
}
