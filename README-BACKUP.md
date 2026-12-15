# wasla-backup — the known-good copy

This repository is a **stable snapshot** of Wasla. Nothing is deployed from it.
The live site is served from the production repository.

## What "known good" means here

A commit lands here only after the build in the production repository has been
checked: the site loads, sign-in works, the moderator panel opens, and the
change that was just made has been seen working. A commit that is merely
"pushed" is not known good. If you are unsure whether a snapshot is good, it
is not.

The snapshot is a whole-repository copy, so it includes the app code, the CSS,
the locale files, the Supabase SQL in `supabase/`, and the icons.

## How to restore

Restore the app from this repository into the production repository:

```bash
git clone https://github.com/Ahmed10934/wasla-backup.git restore
cd restore
git remote add prod https://github.com/Ahmed10934/wasla.git
git push prod main --force
```

That makes production identical to the snapshot and rebuilds the site. Force
pushing rewrites production history, so take a note of the production commit
you are leaving behind first (`git log -1` on production) in case you need to
go back the other way.

Restore a single file instead, when only one thing broke:

```bash
git checkout <good-commit> -- path/to/file
```

## What is not in here

- Secrets: none. The Supabase publishable key in `js/config.js` is public by
  design; the service role key and API keys live in Supabase secrets.
- The database itself. Restoring the app does not restore data. The SQL files
  in `supabase/` rebuild the schema, but not the rows.

## Updating the snapshot

After a change is confirmed good in production:

```bash
git fetch prod
git merge prod/main      # or: git reset --hard prod/main
git push origin main
```
