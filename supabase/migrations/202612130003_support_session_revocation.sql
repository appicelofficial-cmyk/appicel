begin;
create table if not exists private.support_revoked_sessions (
  session_hash text primary key check(session_hash ~ '^[a-f0-9]{64}$'),expires_at timestamptz not null
);
create index if not exists support_revoked_sessions_expiry on private.support_revoked_sessions(expires_at);
alter table private.support_revoked_sessions enable row level security;
revoke all on private.support_revoked_sessions from public,anon,authenticated,service_role;

create or replace function public.support_session_active(p_hash text) returns boolean
language sql security definer set search_path='' as $$
  select p_hash is not null and p_hash ~ '^[a-f0-9]{64}$' and not exists(
    select 1 from private.support_revoked_sessions where session_hash=p_hash and expires_at>clock_timestamp());
$$;
create or replace function public.support_session_revoke(p_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid session digest';end if;
  delete from private.support_revoked_sessions where expires_at<=clock_timestamp();
  -- Cookies have a signed maximum lifetime of one hour, including old cookies.
  insert into private.support_revoked_sessions values(p_hash,clock_timestamp()+interval '1 hour')
    on conflict(session_hash) do update set expires_at=greatest(private.support_revoked_sessions.expires_at,excluded.expires_at);
  return true;
end $$;
revoke all on function public.support_session_active(text),public.support_session_revoke(text) from public,anon,authenticated;
grant execute on function public.support_session_active(text),public.support_session_revoke(text) to service_role;
notify pgrst,'reload schema';
commit;
