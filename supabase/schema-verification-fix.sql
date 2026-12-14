-- Align the existing verification_requests table (created by schema.sql with
-- audio_path / reviewed_by / reviewed_at) with the app and the moderator flow.

alter table public.verification_requests
  add column if not exists photo_path text,
  add column if not exists note text,
  add column if not exists pledge boolean not null default false,
  add column if not exists created_at timestamptz not null default now();

alter table public.verification_requests enable row level security;

drop policy if exists verification_insert_self on public.verification_requests;
create policy verification_insert_self on public.verification_requests
  for insert to authenticated
  with check (profile = auth.uid());

drop policy if exists verification_read on public.verification_requests;
create policy verification_read on public.verification_requests
  for select to authenticated
  using (profile = auth.uid() or public.is_moderator());

drop policy if exists verification_decide on public.verification_requests;
create policy verification_decide on public.verification_requests
  for update to authenticated
  using (public.is_moderator())
  with check (public.is_moderator());

create or replace function public.decide_verification(request_id uuid, approve boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  target uuid;
begin
  if not public.is_moderator() then
    raise exception 'not a moderator';
  end if;

  select profile into target from public.verification_requests where id = request_id;
  if target is null then
    raise exception 'request not found';
  end if;

  update public.verification_requests
     set status = case when approve then 'approved' else 'rejected' end,
         reviewed_by = auth.uid(),
         reviewed_at = now()
   where id = request_id;

  update public.profiles
     set status = case when approve then 'active' else 'rejected' end
   where id = target;
end;
$$;

revoke all on function public.decide_verification(uuid, boolean) from public;
grant execute on function public.decide_verification(uuid, boolean) to authenticated;

-- A queued request to test the moderator flow end to end.
insert into public.verification_requests (profile, audio_path, note, pledge)
values ('1d068de4-6537-4254-832d-658882af7676', '1d068de4-6537-4254-832d-658882af7676/voice-test.webm', 'len=6.4s rms=0.041 silence=0.12', true)
on conflict do nothing;

select count(*) as pending from public.verification_requests where status = 'pending';
