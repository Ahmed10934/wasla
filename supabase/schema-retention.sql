-- Retention and deletion for voice verification.
-- Owner's decision, 15 Dec 2026:
--   * a rejected request is deleted immediately,
--   * an approved clip is kept 7 days and then deleted automatically,
--   * the member may delete her own files, and moderators may delete any.

-- 1. Who may delete the files -------------------------------------------------
drop policy if exists verification_owner_delete on storage.objects;
create policy verification_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'verification' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists verification_moderator_delete on storage.objects;
create policy verification_moderator_delete on storage.objects for delete to authenticated
  using (bucket_id = 'verification' and public.is_moderator());

-- 2. Bookkeeping --------------------------------------------------------------
alter table public.verification_requests
  add column if not exists expires_at timestamptz,
  add column if not exists deleted_at timestamptz;

-- 3. Who removes the files ----------------------------------------------------
-- Supabase refuses direct DELETEs on storage.objects ("Direct deletion from
-- storage tables is not allowed. Use the Storage API instead"), so no SQL
-- function here may delete a file. Deletion happens through the Storage API:
--   * the moderator's browser removes the files when a request is declined,
--   * the member may remove her own files,
--   * the scheduled sweep (supabase/functions/purge-verifications) removes
--     approved clips once their 7 days are up.

-- 4. Decide: approve starts the 7-day clock; reject is recorded by the browser
--    after it has removed the files -------------------------------------------
create or replace function public.decide_verification(request_id uuid, approve boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  req public.verification_requests;
begin
  if not public.is_moderator() then
    raise exception 'not a moderator';
  end if;

  select * into req from public.verification_requests where id = request_id for update;
  if req.id is null then
    raise exception 'request not found';
  end if;

  if approve then
    update public.verification_requests
       set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
           expires_at = now() + interval '7 days'
     where id = request_id;
    update public.profiles set status = 'active' where id = req.profile;
  else
    update public.verification_requests
       set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
           expires_at = null, deleted_at = now()
     where id = request_id;
    update public.profiles set status = 'rejected' where id = req.profile;
  end if;
end;
$$;
revoke all on function public.decide_verification(uuid, boolean) from public;
grant execute on function public.decide_verification(uuid, boolean) to authenticated;

-- 5. What the sweep has to remove ---------------------------------------------
create or replace function public.verifications_due_for_deletion()
returns table (id uuid, audio_path text, photo_path text)
language sql security definer set search_path = public as $$
  select id, audio_path, photo_path
    from public.verification_requests
   where deleted_at is null
     and ( (status = 'approved'
            and coalesce(expires_at, reviewed_at + interval '7 days', created_at + interval '7 days') <= now())
        or status = 'rejected' )
$$;
revoke all on function public.verifications_due_for_deletion() from public;

-- rows approved before this rule existed get the same 7-day clock
update public.verification_requests
   set expires_at = coalesce(reviewed_at, created_at) + interval '7 days'
 where status = 'approved' and expires_at is null;

-- 6. Run the sweep once a day -------------------------------------------------
create extension if not exists pg_cron;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'wasla-purge-verifications') then
    perform cron.unschedule('wasla-purge-verifications');
  end if;
end $$;
-- pg_cron is installed for the sweep; point it at the edge function once it is
-- deployed (see supabase/functions/purge-verifications/README.md).

select 'retention applied' as result;
