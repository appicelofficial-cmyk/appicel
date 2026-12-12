-- Appicel security hardening. Choose appicel-test first; production only after backup verification.
-- No posts, payments, PV history or MFA credentials are deleted or rewritten.
begin;
do $$ begin
 if to_regprocedure('public.support_mfa_state()') is null or to_regclass('public.cell_views') is null then
   raise exception 'Existing Appicel schema is required';
 end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='cell_delete_passwords'
   and column_name='password_hash' and character_maximum_length<74) then
   raise exception 'Review credential column length before applying';
 end if;
end $$;

-- 202612130001_user_delete_limits.sql
create table if not exists private.user_delete_attempts (
  ip_hash text not null check(ip_hash ~ '^[a-f0-9]{64}$'),
  cell_id uuid not null,
  attempted_at timestamptz not null
);
create index if not exists user_delete_ip_time on private.user_delete_attempts(ip_hash,attempted_at);
create index if not exists user_delete_cell_time on private.user_delete_attempts(cell_id,attempted_at);
create index if not exists user_delete_time on private.user_delete_attempts(attempted_at);
alter table private.user_delete_attempts enable row level security;
revoke all on private.user_delete_attempts from public,anon,authenticated,service_role;

create or replace function public.consume_user_delete_attempt(p_ip_hash text,p_cell_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare checked_at timestamptz; n bigint; oldest timestamptz; wait_seconds integer:=0;
begin
  if p_ip_hash is null or p_ip_hash !~ '^[a-f0-9]{64}$' or p_cell_id is null then raise exception 'Invalid identifiers';end if;
  -- Same lock order for all requests; both source-wide and target-wide limits.
  perform pg_advisory_xact_lock(hashtextextended('user-delete-ip:'||p_ip_hash,0));
  perform pg_advisory_xact_lock(hashtextextended('user-delete-cell:'||p_cell_id::text,0));
  checked_at:=clock_timestamp();
  delete from private.user_delete_attempts where attempted_at<=checked_at-interval '15 minutes';
  select count(*),min(attempted_at) into n,oldest from private.user_delete_attempts where ip_hash=p_ip_hash;
  if n>=5 then wait_seconds:=greatest(1,ceil(extract(epoch from oldest+interval '15 minutes'-checked_at))::integer);end if;
  select count(*),min(attempted_at) into n,oldest from private.user_delete_attempts where cell_id=p_cell_id;
  if n>=10 then wait_seconds:=greatest(wait_seconds,1,ceil(extract(epoch from oldest+interval '15 minutes'-checked_at))::integer);end if;
  if wait_seconds>0 then return jsonb_build_object('allowed',false,'retry_after',wait_seconds);end if;
  insert into private.user_delete_attempts values(p_ip_hash,p_cell_id,checked_at);
  return jsonb_build_object('allowed',true,'retry_after',0);
end $$;
revoke all on function public.consume_user_delete_attempt(text,uuid) from public,anon,authenticated;
grant execute on function public.consume_user_delete_attempt(text,uuid) to service_role;


-- 202612130002_secure_cell_views_reconcile.sql
-- Reconcile legacy installations without dropping or rewriting PV history.
alter table public.cell_views enable row level security;
revoke all on public.cell_views from public,anon,authenticated;
grant select on public.cell_views to anon,authenticated;
do $$ declare p record;begin
  for p in select policyname from pg_policies where schemaname='public' and tablename='cell_views' and cmd='INSERT' loop
    execute format('drop policy %I on public.cell_views',p.policyname);
  end loop;
end $$;
create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
create table if not exists private.cell_view_limits (
  cell_id text not null,viewer_id text not null,ip_hash text not null,created_at timestamptz not null default now()
);
alter table private.cell_view_limits enable row level security;
revoke all on private.cell_view_limits from public,anon,authenticated,service_role;
create index if not exists cell_view_limits_viewer_idx on private.cell_view_limits(cell_id,viewer_id,created_at);
create index if not exists cell_view_limits_ip_idx on private.cell_view_limits(cell_id,ip_hash,created_at);
create or replace function public.record_cell_view(p_cell_id text,p_viewer_id text,p_ip_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
declare recorded_at timestamptz;
begin
  if p_cell_id is null or p_cell_id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or p_viewer_id is null or p_viewer_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid identifiers';end if;
  perform pg_advisory_xact_lock(hashtextextended(p_cell_id,0));
  recorded_at:=clock_timestamp();
  if exists(select 1 from private.cell_view_limits where cell_id=p_cell_id and created_at>recorded_at-interval '1 hour'
      and(viewer_id=p_viewer_id or ip_hash=p_ip_hash))
    or exists(select 1 from public.cell_views where cell_id::text=p_cell_id and viewer_id::text=p_viewer_id
      and created_at>(recorded_at-interval '1 hour') at time zone 'UTC') then return false;end if;
  insert into public.cell_views(cell_id,viewer_id,created_at)
    select id,(jsonb_populate_record(null::public.cell_views,jsonb_build_object('viewer_id',p_viewer_id))).viewer_id,
      recorded_at at time zone 'UTC'
    from public.cells where id::text=p_cell_id and expires_at>recorded_at at time zone 'UTC';
  if not found then return false;end if;
  delete from private.cell_view_limits where cell_id=p_cell_id and created_at<=recorded_at-interval '1 hour';
  insert into private.cell_view_limits values(p_cell_id,p_viewer_id,p_ip_hash,recorded_at);
  return true;
end $$;
revoke all on function public.record_cell_view(text,text,text) from public,anon,authenticated;
grant execute on function public.record_cell_view(text,text,text) to service_role;


-- 202612130003_support_session_revocation.sql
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


-- 202612130004_public_table_privileges.sql
-- RLS continues to decide which rows are visible; these grants cap the actions.
do $$ declare t text;begin
  foreach t in array array['cells','cell_views','cell_images','cell_links','comments','cell_delete_passwords','free_cell_posts','image_upload_logs','pending_cell_orders'] loop
    if to_regclass('public.'||t) is not null then
      execute format('revoke all on table public.%I from public,anon,authenticated',t);
      if t=any(array['cells','cell_views','cell_images','cell_links','comments']) then
        execute format('grant select on table public.%I to anon,authenticated',t);
      end if;
    end if;
  end loop;
end $$;

notify pgrst,'reload schema';
commit;
