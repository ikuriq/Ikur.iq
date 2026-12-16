-- Ikur: schema, row-level security and storage.
-- Run once in Supabase: SQL Editor -> New query -> paste all -> Run.
-- Safe to run again: everything is created only if missing.

-- ---------- Profiles ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  username    text unique not null check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null default '',
  public_key  jsonb,                -- ECDH P-256 public key (JWK). Private key never leaves the device.
  last_seen   timestamptz default now(),
  created_at  timestamptz default now()
);
alter table public.profiles enable row level security;

drop policy if exists "profiles readable by signed-in users" on public.profiles;
create policy "profiles readable by signed-in users" on public.profiles
  for select to authenticated using (true);
drop policy if exists "insert own profile" on public.profiles;
create policy "insert own profile" on public.profiles
  for insert to authenticated with check (id = auth.uid());
drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- ---------- Conversations ----------
create table if not exists public.conversations (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz default now(),
  last_message_at timestamptz default now()
);
create table if not exists public.conversation_members (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id         uuid references public.profiles(id) on delete cascade,
  primary key (conversation_id, user_id)
);
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;

create or replace function public.is_member(conv uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from conversation_members
                 where conversation_id = conv and user_id = auth.uid());
$$;

drop policy if exists "members read conversations" on public.conversations;
create policy "members read conversations" on public.conversations
  for select to authenticated using (public.is_member(id));
drop policy if exists "members read membership" on public.conversation_members;
create policy "members read membership" on public.conversation_members
  for select to authenticated using (public.is_member(conversation_id));

-- Find or create the 1:1 conversation with another user.
create or replace function public.open_conversation(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare conv uuid;
begin
  if auth.uid() is null or other is null or other = auth.uid() then
    raise exception 'invalid';
  end if;
  select a.conversation_id into conv
    from conversation_members a
    join conversation_members b on b.conversation_id = a.conversation_id
   where a.user_id = auth.uid() and b.user_id = other
   limit 1;
  if conv is null then
    insert into conversations default values returning id into conv;
    insert into conversation_members values (conv, auth.uid()), (conv, other);
  end if;
  return conv;
end $$;

-- ---------- Messages (end-to-end encrypted: the server only sees ciphertext) ----------
create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid not null references public.profiles(id) on delete cascade,
  ciphertext      text not null,
  iv              text not null,
  created_at      timestamptz default now(),
  read_at         timestamptz,
  expires_at      timestamptz
);
create index if not exists messages_conv_time on public.messages (conversation_id, created_at);
alter table public.messages enable row level security;

drop policy if exists "members read live messages" on public.messages;
create policy "members read live messages" on public.messages
  for select to authenticated
  using (public.is_member(conversation_id) and (expires_at is null or expires_at > now()));
drop policy if exists "members send as themselves" on public.messages;
create policy "members send as themselves" on public.messages
  for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));
drop policy if exists "sender deletes own" on public.messages;
create policy "sender deletes own" on public.messages
  for delete to authenticated using (sender_id = auth.uid());

create or replace function public.mark_read(conv uuid)
returns void language sql security definer set search_path = public as $$
  update messages set read_at = now()
   where conversation_id = conv and sender_id <> auth.uid()
     and read_at is null and public.is_member(conv);
$$;

create or replace function public.touch_conversation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update conversations set last_message_at = new.created_at where id = new.conversation_id;
  return new;
end $$;
drop trigger if exists messages_touch on public.messages;
create trigger messages_touch after insert on public.messages
  for each row execute function public.touch_conversation();

-- Expired messages are hidden by the policy above; this removes them for good.
create or replace function public.purge_expired()
returns void language sql security definer set search_path = public as $$
  delete from messages where expires_at is not null and expires_at < now();
$$;

-- Realtime for new messages and read receipts
do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
alter table public.messages replica identity full;

-- ---------- Encrypted media storage ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', false, 26214400)
on conflict (id) do nothing;

drop policy if exists "members read media" on storage.objects;
create policy "members read media" on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "members upload media" on storage.objects;
create policy "members upload media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and public.is_member(((storage.foldername(name))[1])::uuid));

-- ---------- Private realtime channels (typing, presence, call signalling) ----------
drop policy if exists "members use conversation channels" on realtime.messages;
create policy "members use conversation channels" on realtime.messages
  for all to authenticated
  using (public.is_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid))
  with check (public.is_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid));
-- Ikur: table privileges for signed-in users (row-level security still decides which rows).
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.conversations, public.conversation_members to authenticated;
grant select, insert, delete on public.messages to authenticated;
grant execute on function public.is_member(uuid), public.open_conversation(uuid),
  public.mark_read(uuid), public.purge_expired() to authenticated;
revoke all on public.profiles, public.conversations, public.conversation_members, public.messages from anon;
