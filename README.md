# وصلة · Wasla

A girls-only community app: voice-verified sign-up, private-by-default profiles, a feed with stories, private messages and a help assistant.

Rebuilt from the single-file prototype into a real project you can run, deploy and wrap as an Android app.

---

## Run it

The app is plain HTML, CSS and ES modules. No build step is needed to run or deploy it, but it must be served over HTTP (browsers block ES modules on `file://`).

```bash
# any static server works
python3 -m http.server 5173
# then open http://localhost:5173
```

Deploy to Vercel: import the repo, framework preset **Other**, no build command, output directory `.`. `vercel.json` already sets the security headers and `sw.js` cache rules.

There is also `wasla-preview.html` (one self-contained file) for tapping on a phone without a server. Regenerate it with:

```bash
npm i -D esbuild
node tools/build-preview.mjs
```

---

## Structure

```
index.html              app shell: header, navigation, dialogs, icon sprite
css/tokens.css          design tokens, reset, primitives (buttons, inputs, sheet)
css/app.css             screens and components
js/main.js              boot: theme, language, router, chrome
js/store.js             state, persistence, the visibility model
js/i18n.js              dictionary lookup, RTL handling, applyI18n()
js/locales/*.js         ar, en, fr, es, tr, hi, id (169+ keys each)
js/views/*.js           auth, pending, feed, messages, assistant, profile, settings
js/ui.js                escaping, avatars, toasts, bottom sheet, render hooks
js/config.js            Supabase URL/key and upload limits
sw.js                   offline shell
manifest.webmanifest    installable PWA
supabase/schema.sql     tables, policies, storage buckets
```

Each view exports `html()` (a template string) and `bind(root)` (its event handlers). Adding a screen is one file plus one line in `js/main.js`.

## Languages

Arabic (RTL), English, French, Spanish, Turkish, Hindi, Indonesian. The switch is in the header and in Settings, and it changes every string including the empty states, dialogs and errors. `dir` flips to `rtl` for Arabic. To add a language, copy `js/locales/en.js`, translate the values, and add it to the list in `js/i18n.js`.

---

## The visibility model

This is the part that matters most, so it is written down twice: in `js/store.js` and in `supabase/schema.sql`.

| Who | Can see |
| --- | --- |
| Author | everything they created |
| Accepted follower | a private profile, and posts marked `followers` |
| Any approved member | a public profile, and posts marked `public` |
| Nobody else | posts marked `private` |
| Moderator | reports and verification requests only |

Rules the code enforces:

- A new account is **private** and **pending** until a moderator approves it (`freshState()` in `js/store.js`, `handle_new_user()` in the schema). Nothing promotes an account by default.
- Going public is a deliberate, confirmed action. The switch does not flip until the owner confirms in the dialog, and it re-reads its state from the store on every render, so it cannot drift out of sync.
- Every post carries its own `audience`, chosen before publishing. The list is filtered through `canSee()` on every render.
- Media is never served from a public URL. In the local build photos stay in the browser. In the Supabase build they go to a **private** bucket and are shown through a short-lived signed URL issued only after the same visibility check.

## What this build is, and what it is not

Implemented and working: sign-in with voice recording (real `MediaRecorder`), the pending-verification flow, moderator approval, feed with stories and audience control, comments, likes, saves, reposts, sharing, private notes and a conversation, the help assistant, profile privacy switches, weekly check-in, settings, dark mode, seven languages, offline shell.

Not implemented, because it needs your accounts: real Google sign-in, a database, real image storage, push notifications, and true end-to-end encryption for messages. The messages screen says so on screen instead of claiming encryption it does not have.

## Android (APK)

The app is a PWA, so it can be wrapped without rewriting:

```bash
npm i @capacitor/core @capacitor/cli @capacitor/android
npx cap init wasla app.wasla.mobile --web-dir=.
npx cap add android
npx cap sync android
npx cap open android      # then Build > Build Bundle(s)/APK(s) in Android Studio
```

The microphone (voice verification) needs `RECORD_AUDIO` in `android/app/src/main/AndroidManifest.xml`, and Android requires HTTPS for `getUserMedia`, so point the Capacitor `server.url` at the Vercel deployment while testing. Play Store release also needs a signed bundle and a privacy policy.

## Fixes over the original file

- Language switching used to swap only a handful of `data-ar`/`data-en` attributes; most text stayed Arabic, and posts written in the other language disappeared from the feed. Now every string comes from one dictionary, and posts are shown whatever language they were written in, with their own `dir`.
- `innerHTML` with raw user text (post text, comments, names) allowed markup injection. All interpolation goes through `esc()`.
- The verification step was decorative: the pending screen let anyone approve themselves with no record. Approval now goes through a request in the moderator queue.
- `alert`/`confirm`/`prompt` were used for comments, stories, sharing and feedback. Replaced with an accessible bottom sheet, toasts and inline forms.
- Media selection kept an object URL alive and lost the file on re-render; previews now survive re-renders, images are downscaled before storing, and oversized files are rejected with a message.
- The phone field showed even when Google was selected (`[hidden]` lost to a `display:flex` class). Fixed globally in the CSS.
- Privacy switches and the account type were not saved and could reset to public on re-render. They are persisted and re-read from the store.
- Fake data: invented authors, posts and follower counts are gone. The app starts empty.
- Layout: fixed bottom bar covering content, a 280px fixed chat box, contrast and focus states, 44px touch targets, keyboard support (Enter sends, Escape closes), `aria-live` for toasts, a skip link, and a real desktop layout (sidebar, feed, right rail).

## Verification

Checked in headless Chrome at 390px and 1440px, in all seven languages, light and dark: no console errors, no exceptions, every view renders, publishing and the privacy confirmation work. Not verified: a real microphone recording (no device mic in the test browser), a deployed Supabase project (none exists yet), and the Capacitor build.
