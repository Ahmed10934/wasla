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

-- 3. One place that removes the files -----------------------------------------
create or replace function public.verification_drop_files(p_audio text, p_photo text)
returns void
language sql security definer set search_path = public
as $$
  delete from storage.objects
   where bucket_id = 'verification'
     and name = any (array_remove(array[p_audio, p_photo], null));
$$;
revoke all on function public.verification_drop_files(text, text) from public;

-- 4. Decide: reject deletes now, approve starts the 7-day clock ---------------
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
    perform public.verification_drop_files(req.audio_path, req.photo_path);
  end if;
end;
$$;
revoke all on function public.decide_verification(uuid, boolean) from public;
grant execute on function public.decide_verification(uuid, boolean) to authenticated;

-- 5. Sweep: approved clips past their date, plus any rejected row still holding files
create or replace function public.purge_expired_verifications()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select id, audio_path, photo_path from public.verification_requests
     where deleted_at is null
       and ( (status = 'approved' and expires_at is not null and expires_at <= now())
          or status = 'rejected' )
  loop
    perform public.verification_drop_files(r.audio_path, r.photo_path);
    update public.verification_requests set deleted_at = now() where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.purge_expired_verifications() from public;

-- 6. Run the sweep once a day -------------------------------------------------
create extension if not exists pg_cron;
do $$
begin
  if exists (select 1 from cron.job where jobname = 'wasla-purge-verifications') then
    perform cron.unschedule('wasla-purge-verifications');
  end if;
end $$;
select cron.schedule('wasla-purge-verifications', '17 3 * * *', $$select public.purge_expired_verifications();$$);

select 'retention applied' as result;
