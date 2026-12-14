-- ============================================================================
-- Wasla — display name and unique handle
--
-- A profile has two identifiers:
--   display_name  what people see, free text, may repeat
--   handle        the unique @name, Latin or Arabic letters, digits, underscore
-- The handle is enforced here: shape by a check constraint, uniqueness by an
-- index that ignores case for Latin letters, and a function that turns a
-- duplicate into a readable error instead of a raw database failure.
-- ============================================================================

alter table public.profiles
  add column if not exists handle text;

-- 3-20 characters: Latin a-z, Arabic letters, digits, underscore.
alter table public.profiles
  drop constraint if exists profiles_handle_shape;
alter table public.profiles
  add constraint profiles_handle_shape
  check (handle is null or handle ~ '^[A-Za-z0-9_\u0600-\u06FF]{3,20}$');

-- One handle per member, case-insensitive for Latin.
create unique index if not exists profiles_handle_unique
  on public.profiles (lower(handle))
  where handle is not null;

-- Is this handle free? Callable by anyone signed in, reveals only yes/no.
create or replace function public.handle_available(candidate text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select candidate ~ '^[A-Za-z0-9_\u0600-\u06FF]{3,20}$'
     and not exists (select 1 from public.profiles p where lower(p.handle) = lower(candidate));
$$;

grant execute on function public.handle_available(text) to authenticated;

-- Claim a handle. Clear errors: shape, taken, not signed in.
create or replace function public.set_handle(candidate text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  me uuid := auth.uid();
  clean text := btrim(candidate);
begin
  if me is null then
    raise exception 'not signed in';
  end if;

  if clean !~ '^[A-Za-z0-9_\u0600-\u06FF]{3,20}$' then
    raise exception 'handle_shape';
  end if;

  if exists (select 1 from public.profiles p where lower(p.handle) = lower(clean) and p.id <> me) then
    raise exception 'handle_taken';
  end if;

  update public.profiles set handle = clean where id = me;
  return clean;
exception
  when unique_violation then
    raise exception 'handle_taken';
end;
$$;

grant execute on function public.set_handle(text) to authenticated;

-- New accounts: keep the name from Google, leave the handle empty until claimed.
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
