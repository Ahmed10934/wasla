# purge-verifications

Deletes verification files when their time is up: an approved clip 7 days after
approval, and anything still attached to a declined request. Supabase refuses
direct DELETEs on `storage.objects`, so this runs through the Storage API with
the service role.

## Deploy

```bash
supabase functions deploy purge-verifications --no-verify-jwt
```

`--no-verify-jwt` is required: the caller is the scheduler, not a signed-in
member, and the function checks the service role key itself.

## Schedule it once a day

Run this in the SQL editor (pg_cron is already enabled):

```sql
select cron.schedule(
  'wasla-purge-verifications',
  '17 3 * * *',
  $$
  select net.http_post(
    url     := 'https://uguqrafpgbnccctcjoco.supabase.co/functions/v1/purge-verifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || current_setting('app.service_role_key', true)
    ),
    body    := '{}'::jsonb
  );
  $$
);
```

`pg_net` must be enabled (Dashboard -> Database -> Extensions). If scheduling
from SQL is awkward, Supabase's own Cron integration can call the same function
URL daily with the service role key.

Until it is scheduled, `select * from public.verifications_due_for_deletion();`
lists what is due, and the same files can be removed by hand from Storage.
