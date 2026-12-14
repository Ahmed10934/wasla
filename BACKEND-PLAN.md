# Backend plan: Supabase + Vercel + Cloudflare

Checked 14 Dec 2026 against the vendors' own pricing pages (links at the end). Free tiers change; re-check before you commit.

## Recommendation

**Supabase for auth, database and policies; Vercel for hosting; Cloudflare for the domain and, once media grows, for storage.**

Why Supabase for this app:

- **Google sign-in is built in.** `signInWithOAuth({ provider: 'google' })`, no server code.
- **Row-level security is the privacy model.** The visibility rules (private by default, followers-only posts, author-only posts) run in the database, so a client bug cannot leak a photo. Firebase's security rules can do this too, but they are harder to read and easier to get wrong for a feed.
- **Unlimited API requests on the free tier.** A feed app reads a lot; Supabase does not meter requests, Firebase meters reads and downloads.
- **Postgres.** Follows, visibility and moderation queries are plain SQL.

Free tier, as published today:

| | Supabase Free | Firebase Spark (no-cost) |
| --- | --- | --- |
| Database | 500 MB Postgres | Firestore 1 GiB stored |
| File storage | 1 GB, 50 MB max per file | Cloud Storage 5 GB stored |
| Bandwidth | 5 GB egress (+5 GB cached) | 10 GiB/month network egress, 1 GB/day download |
| Auth | 50,000 monthly active users, Google OAuth included | 50,000 MAU |
| Requests | unlimited API requests | billed per read/write/download |
| Catches | projects pause after 1 week of inactivity; 2 active projects; no automatic backups on Free | Spark has no Cloud Functions; NoSQL, no SQL joins |

**Where the photos go.** Do not use a public image host (`imgcloud`, Imgur, a public bucket) for member photos. A public image URL is readable by anyone who gets the link, forever, with no login, and it defeats the private-by-default rule the owner cares about. Use Supabase Storage's **private** bucket first (1 GB free is roughly 1,000–2,500 compressed photos at the app's 4 MB limit and 1000px downscale). When that fills, move media to **Cloudflare R2** (10 GB-month free, zero egress fees) with private buckets and signed URLs. The client already keeps media behind `CONFIG.mediaBucket` and a signed-URL TTL, so the switch is one adapter, not a rewrite.

Firebase is the better pick only if you would rather have one vendor and 5 GB of media up front, and you accept Firestore's read billing and no SQL. Appwrite's free tier is smaller than both for storage and its paid plans start at $10/month.

## Data model

Full DDL with policies: `supabase/schema.sql`. Shape:

```
auth.users ──1:1── profiles (visibility: private|public, status: pending|active|rejected)
profiles ──*── posts (audience: public|followers|private, media_path)
posts ──*── comments, post_likes, post_saves
profiles ──*── stories (24h expiry, same audience rule)
conversations ──*── conversation_members ──*── messages
verification_requests (audio_path, status) ── reviewed by moderators
reports (post or profile, reason)
moderators (profile)
```

Three helpers do the work: `can_view_profile(uuid)`, `can_view_post(author, audience)`, `is_conversation_member(uuid)`. Every table's read policy is one of those, so there is one place to audit.

## Auth flow (Google)

1. In Google Cloud: create a project, configure the OAuth consent screen, create a **Web application** OAuth client. Authorised JavaScript origin: `https://<your-domain>`. Authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
2. In Supabase: Authentication → Providers → Google, paste the client ID and secret.
3. In the client: `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin } })`. On return, `supabase.auth.getSession()` gives the user; the `on_auth_user_created` trigger creates a profile with `visibility = 'private'`, `status = 'pending'`.
4. The user records a voice clip, uploads it to the private `verification` bucket, and inserts a row in `verification_requests`. A moderator approves with `approve_verification(id)`, which is the only path that sets `status = 'active'`.
5. Never ship the service-role key to the client. The anon key plus RLS is the whole security model; the service-role key belongs only in Edge Functions.

Add the same for phone (Supabase Auth OTP) if you want the second button to work; it needs an SMS provider (Twilio or similar), which is paid.

## Media flow (the part that must not leak)

Upload: client → `storage.from('media').upload('<uid>/<uuid>.jpg', file)`; store only the path on the post.
Read: the client asks an Edge Function for a signed URL; the function checks the same visibility rule, then signs for 60 seconds.

```ts
// supabase/functions/sign-media/index.ts  (starting point — deploy and test)
import { createClient } from "jsr:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const { path } = await req.json();
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: req.headers.get("Authorization")! } } }
  );

  // the post row is only visible if the caller may see it — RLS does the check
  const { data: post } = await supabase.from("posts").select("id, media_path").eq("media_path", path).maybeSingle();
  if (!post) return new Response("forbidden", { status: 403 });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data, error } = await admin.storage.from("media").createSignedUrl(path, 60);
  if (error) return new Response(error.message, { status: 400 });
  return Response.json({ url: data.signedUrl });
});
```

Because the lookup runs with the caller's JWT, a post the caller may not see simply does not come back, so no signature is issued. That is the whole trick: the check and the signing happen on the server, never in the client.

## Steps, in order

1. GitHub: create the repo, push this project.
2. Supabase: create the project, run `supabase/schema.sql`, add your own profile to `moderators`.
3. Google Cloud: OAuth client, then paste the credentials into Supabase → Auth → Google.
4. Vercel: import the repo (framework: Other, no build command), add the domain.
5. Cloudflare: point the domain's DNS at Vercel; later, create the R2 bucket when media outgrows 1 GB.
6. Client: put the project URL and anon key in `js/config.js`, then replace the local store calls in `js/store.js` with `supabase.from(...)` calls. The visibility functions already match the SQL.
7. Android: Capacitor wrap (see README), then Play Console when you are ready to publish.

## What still needs your accounts

- A Google Cloud project and OAuth client (client ID + secret).
- A Supabase project (URL + anon key) and its database password.
- A Vercel account, and a Cloudflare account for the domain and DNS.
- An Android signing key and a Play Console account ($25 one-time) for the APK release.
- A privacy policy and a moderation policy page before you publish to the Play Store: a girls-only, voice-verified community collects voice recordings and faces, which is sensitive data under both the Play Store rules and GDPR-style laws.

## Sources

- Supabase pricing (Free: 500 MB database, 1 GB storage, 5 GB egress, 50k MAU, paused after 1 week, 50 MB upload): https://supabase.com/pricing
- Supabase Google sign-in setup: https://supabase.com/docs/guides/auth/social-login/auth-google
- Firebase pricing (Spark: 1 GiB Firestore, 5 GB Cloud Storage, 1 GB/day download, 50k MAU): https://firebase.google.com/pricing
- Cloudflare R2 pricing (10 GB-month free, free egress): https://developers.cloudflare.com/r2/pricing/
