# Resume note — paused until 23 December 2026

The owner asked to shelve Wasla for a week on 16 December 2026. Nothing is deployed, nothing is running, and no APK was sent after Beta-12. This file exists so the next session can pick up without guessing.

## Where the code is

| What | Where | Head |
| --- | --- | --- |
| Site (app) | `Ahmed10934/wasla-v2`, branch `design/mix` | `1ba2e70` |
| Android wrapper | `Ahmed10934/wasla-app-v2`, `main` | `00705c1` |
| Public preview | `Ahmed10934/wasla-preview` (GitHub Pages) | refreshed to the same code |

Live site `https://wasla-omega-six.vercel.app/` still serves the old build `d0fced5`. Do not deploy without the owner's decision.

## Held build (not sent)

`Wasla-Android-Beta-14-HELD.apk` — versionCode 14, version 2.3. It carries everything from batches 2, 3 and 4 plus the edit-profile fix. The APK lives in a temporary downloads folder, so rebuild rather than trust the path:

```
# from a checkout of wasla-app-v2
node tools/stage-mobile.mjs
rm -rf android/app/src/main/assets/public && cp -r www android/app/src/main/assets/public
cd android && JAVA_HOME=<jdk21> ANDROID_HOME=<sdk> ./gradlew assembleDebug --offline
```

## What is done and proven

- Feed on Supabase: posts, comments, likes, saves, reposts; realtime plus polling. Two-account proof: A acts, B sees it after a reload; a save stays private to the saver.
- Last seen: written on activity, shown in the one-to-one chat header, with an Activity status switch that hides it.
- Instagram shell: home Following / For you, explore grid, search for accounts and hashtags, activity screen.
- Member profiles: counts, follow/unfollow, followers and following lists, follow requests with Accept and Decline.
- Single post screen: like, save, repost, comment, tappable @mentions.
- Own profile: Posts / Saved / Liked grids from the database.
- Blocked accounts: block and unblock from a profile, list in settings, hidden in both directions at the database level.
- Message bubbles hug their text; repost button restored.

## Fixed along the way (worth knowing)

- `profiles` update policy recursed, so **every profile update failed silently** (name, bio, handle). Replaced with a security-definer helper. Edit-profile is now proven through the screen.
- The Following tab queried a column that does not exist (`status` instead of `state`).
- Composer claimed photos stay on the device; it now states the real upload path.
- Story row was clipped by a negative margin.

## Open items

1. **Private-account decision (owner).** Should a private account be findable by name or handle with only name and handle visible, like Instagram, or stay unsearchable? The follow-request machinery exists and is tested at the database level but is unreachable from the UI until this is answered.
2. **Activity realtime unproven.** The channel is wired and the socket connects, but events never arrived in the test environment; the screen updates on a 6-second poll. Do not claim live notifications until one is seen.
3. **QA accounts in production.** `qa.feed.a@wasla.test` and `qa.feed.b@wasla.test` (fixed ids in `supabase/qa-cleanup.sql`) still hold the only posts in the feed. Run that script once the owner confirms a batch works, then report the five zero counts.
4. Media attached to a post uploads to private storage and is readable only by members who can see the post. Video is excluded from the product.

## Database changes applied to production (project `uguqrafpgbnccctcjoco`)

`schema-feed.sql` (reposts table, realtime publication, media read policy), `blocks` table with block-aware `can_view_profile` / `can_view_post` and `my_blocked()`, `member_stats()` and `member_follows()`, `follows` auto-pending trigger for private accounts, `profiles.show_last_seen` and `profiles.last_seen_at`, and the repaired `profiles_update_own` policy. All applied by hand through the dashboard SQL editor; the files in `supabase/` are the record.
