-- ============================================================================
-- Wasla — moderation, verification queue, complaints and ratings
-- Run in the Supabase SQL editor after schema.sql.
--
-- Everything here is enforced in Postgres, not in the interface:
--   * Only rows in public.moderators can read the queue, reports or ratings.
--   * A member can insert a report for herself and read only her own.
--   * Verification media lives in the private "verification" bucket; a member
--     can upload her own folder, only moderators can read any of it.
--   * Approval/rejection of an account is a moderator-only update.
-- ============================================================================

-- ---------------------------------------------------------------- reports
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('complaint', 'review', 'rating')),
  subject_profile uuid references public.profiles (id) on delete set null,
  stars int check (stars is null or (stars between 1 and 5)),
  body text not null default '' check (char_length(body) <= 2000),
  contact text,
  status text not null default 'open' check (status in ('open', 'handled', 'closed')),
  created_at timestamptz not null default now()
);

create index if not exists reports_created_idx on public.reports (created_at desc);
create index if not exists reports_status_idx on public.reports (status);

alter table public.reports enable row level security;

drop policy if exists reports_insert_self on public.reports;
create policy reports_insert_self on public.reports
  for insert to authenticated
  with check (reporter = auth.uid() or reporter is null);

drop policy if exists reports_read_own on public.reports;
create policy reports_read_own on public.reports
  for select to authenticated
  using (reporter = auth.uid() or public.is_moderator());

drop policy if exists reports_moderator_update on public.reports;
create policy reports_moderator_update on public.reports
  for update to authenticated
  using (public.is_moderator())
  with check (public.is_moderator());

-- ------------------------------------------------------ verification queue
create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  profile uuid not null references public.profiles (id) on delete cascade,
  voice_path text,
  photo_path text,
  note text,
  pledge boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists verification_status_idx on public.verification_requests (status, created_at desc);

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

-- A moderator decision also flips the profile status, in one statement, so the
-- interface can never approve an account without the database agreeing.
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
         decided_by = auth.uid(),
         decided_at = now()
   where id = request_id;

  update public.profiles
     set status = case when approve then 'active' else 'rejected' end
   where id = target;
end;
$$;

revoke all on function public.decide_verification(uuid, boolean) from public;
grant execute on function public.decide_verification(uuid, boolean) to authenticated;

-- Moderators need to read every profile to review accounts and reports.
drop policy if exists profiles_moderator_read on public.profiles;
create policy profiles_moderator_read on public.profiles
  for select to authenticated
  using (public.is_moderator());

-- --------------------------------------------------------------- storage
insert into storage.buckets (id, name, public)
values ('verification', 'verification', false)
on conflict (id) do nothing;

-- A member writes only into a folder named after her own user id.
drop policy if exists verification_upload_own on storage.objects;
create policy verification_upload_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'verification'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists verification_read_own on storage.objects;
create policy verification_read_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'verification'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_moderator())
  );

-- --------------------------------------------------------------- helpers
-- Who am I, according to the database: used by the hidden admin entry to decide
-- whether to open at all. Never trusted for writes; every policy re-checks.
create or replace function public.whoami()
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'id', auth.uid(),
    'moderator', public.is_moderator(),
    'status', (select status from public.profiles where id = auth.uid())
  );
$$;

grant execute on function public.whoami() to authenticated;
