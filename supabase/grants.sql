-- Ikur: table privileges for signed-in users (row-level security still decides which rows).
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.conversations, public.conversation_members to authenticated;
grant select, insert, delete on public.messages to authenticated;
grant execute on function public.is_member(uuid), public.open_conversation(uuid),
  public.mark_read(uuid), public.purge_expired() to authenticated;
revoke all on public.profiles, public.conversations, public.conversation_members, public.messages from anon;
