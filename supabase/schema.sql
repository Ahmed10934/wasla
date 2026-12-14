-- ============================================================================
-- Wasla — Postgres schema + row-level security for Supabase
-- Run in the Supabase SQL editor on a fresh project.
--
-- Privacy rules encoded here (and mirrored in js/store.js):
--   * A new account is PRIVATE. Nothing defaults to public.
--   * A profile is readable by: its owner, accepted followers, any member when
--     the profile is public, and moderators.
--   * A post is readable by: its author, accepted followers when audience =
--     'followers', any member when audience = 'public'. Never more.
--   * Media lives in private buckets. Only the object path is stored; the app
--     asks an Edge Function for a short-lived signed URL after the same
--     visibility check. No public bucket, no public URL, ever.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- roles
create table if not exists public.moderators (
  profile uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.is_moderator()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.moderators m where m.profile = auth.uid());
$$;

-- ---------------------------------------------------------------- profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  avatar_path text,
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  hide_following boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected')),
  created_at timestamptz not null default now()
);

-- Every new auth user starts pending + private. Never public, never active.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, visibility, status)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), 'عضوة جديدة'),
    'private',
    'pending'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- follows
create table if not exists public.follows (
  follower uuid not null references public.profiles (id) on delete cascade,
  followee uuid not null references public.profiles (id) on delete cascade,
  state text not null default 'pending' check (state in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);

create or replace function public.is_accepted_follower(follower uuid, followee uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.follows f
    where f.follower = $1 and f.followee = $2 and f.state = 'accepted'
  );
$$;

create or replace function public.can_view_profile(target uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select
    target = auth.uid()
    or public.is_moderator()
    or exists (select 1 from public.profiles p where p.id = target and p.visibility = 'public')
    or public.is_accepted_follower(auth.uid(), target);
$$;

-- ---------------------------------------------------------------- posts
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references public.profiles (id) on delete cascade,
  body text check (char_length(body) <= 900),
  media_path text,
  media_type text check (media_type in ('image', 'video')),
  audience text not null default 'followers' check (audience in ('public', 'followers', 'private')),
  created_at timestamptz not null default now(),
  check (body is not null or media_path is not null)
);
create index if not exists posts_author_created_idx on public.posts (author, created_at desc);

create or replace function public.can_view_post(p_author uuid, p_audience text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select case
    when p_author = auth.uid() then true
    when public.is_moderator() then true
    when p_audience = 'private' then false
    when p_audience = 'followers' then public.is_accepted_follower(auth.uid(), p_author)
    when p_audience = 'public' then public.can_view_profile(p_author)
    else false
  end;
$$;

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post uuid not null references public.posts (id) on delete cascade,
  author uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 240),
  created_at timestamptz not null default now()
);

create table if not exists public.post_likes (
  post uuid not null references public.posts (id) on delete cascade,
  profile uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post, profile)
);

create table if not exists public.post_saves (
  post uuid not null references public.posts (id) on delete cascade,
  profile uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post, profile)
);

create table if not exists public.stories (
  id uuid primary key default gen_random_uuid(),
  author uuid not null references public.profiles (id) on delete cascade,
  body text check (char_length(body) <= 180),
  media_path text,
  audience text not null default 'followers' check (audience in ('public', 'followers', 'private')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);

-- ---------------------------------------------------------------- messaging
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation uuid not null references public.conversations (id) on delete cascade,
  profile uuid not null references public.profiles (id) on delete cascade,
  primary key (conversation, profile)
);

create or replace function public.is_conversation_member(c uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.conversation_members m
    where m.conversation = c and m.profile = auth.uid()
  );
$$;

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation uuid not null references public.conversations (id) on delete cascade,
  sender uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation_idx on public.messages (conversation, created_at);

-- ---------------------------------------------------------------- moderation
create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  profile uuid not null references public.profiles (id) on delete cascade,
  audio_path text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references public.profiles (id) on delete cascade,
  target_post uuid references public.posts (id) on delete cascade,
  target_profile uuid references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 500),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

-- Approving a request flips the profile to active. Moderators only.
create or replace function public.approve_verification(request_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare req public.verification_requests;
begin
  if not public.is_moderator() then
    raise exception 'not a moderator';
  end if;
  select * into req from public.verification_requests where id = request_id for update;
  if req.id is null then
    raise exception 'request not found';
  end if;
  update public.verification_requests
     set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now()
   where id = request_id;
  update public.profiles set status = 'active' where id = req.profile;
end;
$$;

-- ---------------------------------------------------------------- RLS
alter table public.profiles enable row level security;
alter table public.follows enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.post_likes enable row level security;
alter table public.post_saves enable row level security;
alter table public.stories enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.verification_requests enable row level security;
alter table public.reports enable row level security;
alter table public.moderators enable row level security;

-- profiles: readable by the visibility rule; you can only write your own row
create policy profiles_read on public.profiles for select using (public.can_view_profile(id));
create policy profiles_insert_own on public.profiles for insert with check (id = auth.uid());
create policy profiles_update_own on public.profiles for update
  using (id = auth.uid())
  with check (
    id = auth.uid()
    -- status changes only through approve_verification()
    and status = (select p.status from public.profiles p where p.id = auth.uid())
  );

-- follows: your own edges; the followee accepts
create policy follows_read on public.follows for select
  using (follower = auth.uid() or followee = auth.uid() or public.is_moderator());
create policy follows_insert on public.follows for insert with check (follower = auth.uid());
create policy follows_update on public.follows for update
  using (followee = auth.uid() or follower = auth.uid())
  with check (followee = auth.uid() or follower = auth.uid());
create policy follows_delete on public.follows for delete
  using (follower = auth.uid() or followee = auth.uid());

-- posts: the audience rule is the only read path
create policy posts_read on public.posts for select
  using (public.can_view_post(author, audience));
create policy posts_insert on public.posts for insert
  with check (
    author = auth.uid()
    and exists (select 1 from public.profiles p where p.id = auth.uid() and p.status = 'active')
  );
create policy posts_update on public.posts for update using (author = auth.uid()) with check (author = auth.uid());
create policy posts_delete on public.posts for delete using (author = auth.uid() or public.is_moderator());

-- comments: readable exactly when the parent post is readable
create policy comments_read on public.comments for select
  using (exists (select 1 from public.posts p where p.id = post and public.can_view_post(p.author, p.audience)));
create policy comments_insert on public.comments for insert
  with check (
    author = auth.uid()
    and exists (select 1 from public.posts p where p.id = post and public.can_view_post(p.author, p.audience))
  );
create policy comments_delete on public.comments for delete using (author = auth.uid() or public.is_moderator());

create policy likes_read on public.post_likes for select
  using (exists (select 1 from public.posts p where p.id = post and public.can_view_post(p.author, p.audience)));
create policy likes_write on public.post_likes for insert with check (profile = auth.uid());
create policy likes_delete on public.post_likes for delete using (profile = auth.uid());

create policy saves_own on public.post_saves for all using (profile = auth.uid()) with check (profile = auth.uid());

create policy stories_read on public.stories for select
  using (expires_at > now() and public.can_view_post(author, audience));
create policy stories_insert on public.stories for insert with check (author = auth.uid());
create policy stories_delete on public.stories for delete using (author = auth.uid());

create policy conversations_member_read on public.conversations for select using (public.is_conversation_member(id));
create policy conversation_members_read on public.conversation_members for select using (public.is_conversation_member(conversation));
create policy messages_read on public.messages for select using (public.is_conversation_member(conversation));
create policy messages_insert on public.messages for insert
  with check (sender = auth.uid() and public.is_conversation_member(conversation));

-- verification: you see your own request, moderators see all
create policy verification_read on public.verification_requests for select
  using (profile = auth.uid() or public.is_moderator());
create policy verification_insert on public.verification_requests for insert with check (profile = auth.uid());
create policy verification_update on public.verification_requests for update
  using (public.is_moderator()) with check (public.is_moderator());

create policy reports_insert on public.reports for insert with check (reporter = auth.uid());
create policy reports_read on public.reports for select using (reporter = auth.uid() or public.is_moderator());

create policy moderators_read on public.moderators for select using (public.is_moderator());

-- ---------------------------------------------------------------- storage
-- Two PRIVATE buckets. Nothing here is ever public.
insert into storage.buckets (id, name, public)
values ('media', 'media', false), ('verification', 'verification', false)
on conflict (id) do nothing;

-- Uploads land in a folder named after the owner: media/<uid>/<file>
create policy media_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy media_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

create policy verification_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'verification' and (storage.foldername(name))[1] = auth.uid()::text);
create policy verification_moderator_read on storage.objects for select to authenticated
  using (bucket_id = 'verification' and public.is_moderator());
