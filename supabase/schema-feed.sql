-- Feed: reposts, realtime for the feed tables, and media readable by the
-- members who may read the post it belongs to.
--
-- Run in the Supabase SQL editor. Safe to run twice.

-- ---------------------------------------------------------------- reposts
create table if not exists public.post_reposts (
  post uuid not null references public.posts (id) on delete cascade,
  profile uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post, profile)
);
create index if not exists post_reposts_post_idx on public.post_reposts (post);

alter table public.post_reposts enable row level security;

drop policy if exists reposts_read on public.post_reposts;
create policy reposts_read on public.post_reposts for select
  using (exists (select 1 from public.posts p where p.id = post and public.can_view_post(p.author, p.audience)));

drop policy if exists reposts_insert on public.post_reposts;
create policy reposts_insert on public.post_reposts for insert with check (profile = auth.uid());

drop policy if exists reposts_delete on public.post_reposts;
create policy reposts_delete on public.post_reposts for delete using (profile = auth.uid());

-- ---------------------------------------------------------------- indexes
create index if not exists comments_post_created_idx on public.comments (post, created_at);
create index if not exists post_likes_post_idx on public.post_likes (post);
create index if not exists post_saves_post_idx on public.post_saves (post);

-- ---------------------------------------------------------------- media
-- A picture attached to a post is readable exactly when that post is readable.
-- Nothing here makes the bucket public: the client still asks for a signed URL,
-- and only gets one for media on a post it is allowed to read.
drop policy if exists media_post_read on storage.objects;
create policy media_post_read on storage.objects for select to authenticated
  using (
    bucket_id = 'media'
    and exists (
      select 1 from public.posts p
      where p.media_path = storage.objects.name
        and public.can_view_post(p.author, p.audience)
    )
  );

-- ---------------------------------------------------------------- realtime
do $$
declare t text;
begin
  foreach t in array array['posts', 'comments', 'post_likes', 'post_saves', 'post_reposts'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
