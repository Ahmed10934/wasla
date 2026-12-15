alter table public.conversations add column if not exists retention text not null default 'off';
do $$ begin
  alter table public.conversations add constraint conversations_retention_check
    check (retention in ('off','24h','7d','90d','after_seen'));
exception when duplicate_object then null; end $$;
alter table public.conversation_members add column if not exists last_read_at timestamptz;

create or replace function public.retention_interval(mode text) returns interval
language sql immutable as $$
  select case mode when '24h' then interval '24 hours' when '7d' then interval '7 days'
                   when '90d' then interval '90 days' else null end;
$$;

create or replace function public.set_conversation_retention(thread uuid, mode text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if mode is null or mode not in ('off','24h','7d','90d','after_seen') then raise exception 'bad_mode'; end if;
  if not exists (select 1 from public.conversation_members m
                 where m.conversation = thread and m.profile = auth.uid()) then
    raise exception 'not a participant';
  end if;
  update public.conversations set retention = mode where id = thread;
  return mode;
end $$;
revoke all on function public.set_conversation_retention(uuid, text) from public, anon;
grant execute on function public.set_conversation_retention(uuid, text) to authenticated;

create or replace function public.thread_retention(thread uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare mode text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select c.retention into mode from public.conversations c
    where c.id = thread
      and exists (select 1 from public.conversation_members m
                  where m.conversation = thread and m.profile = auth.uid());
  return coalesce(mode, 'off');
end $$;
revoke all on function public.thread_retention(uuid) from public, anon;
grant execute on function public.thread_retention(uuid) to authenticated;

create or replace function public.mark_thread_read(thread uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  update public.conversation_members m set last_read_at = clock_timestamp()
   where m.conversation = thread and m.profile = auth.uid();
end $$;
revoke all on function public.mark_thread_read(uuid) from public, anon;
grant execute on function public.mark_thread_read(uuid) to authenticated;

create or replace function public.message_visible(m_conv uuid, m_created timestamptz, m_sender uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when c.retention in ('24h','7d','90d')
      then m_created > clock_timestamp() - public.retention_interval(c.retention)
    when c.retention = 'after_seen' then
      not exists (select 1 from public.conversation_members o
                   where o.conversation = m_conv and o.profile <> m_sender
                     and o.last_read_at is not null and o.last_read_at >= m_created)
    else true
  end
  from public.conversations c where c.id = m_conv;
$$;

drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select
  using (public.is_conversation_member(conversation)
         and public.message_visible(conversation, created_at, sender));

create or replace function public.purge_expired_messages()
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.messages m using public.conversations c
   where c.id = m.conversation and c.retention in ('24h','7d','90d')
     and m.created_at <= clock_timestamp() - public.retention_interval(c.retention);
  get diagnostics n = row_count;
  delete from public.messages m
   where exists (select 1 from public.conversations c
                  where c.id = m.conversation and c.retention = 'after_seen')
     and exists (select 1 from public.conversation_members o
                  where o.conversation = m.conversation and o.profile <> m.sender
                    and o.last_read_at is not null and o.last_read_at >= m.created_at);
  return n;
end $$;
revoke all on function public.purge_expired_messages() from public, anon, authenticated;

do $$ begin
  perform cron.schedule('wasla-purge-messages', '7 * * * *', 'select public.purge_expired_messages()');
exception when others then null; end $$;
select 'retention applied' as applied;
