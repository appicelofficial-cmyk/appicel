begin;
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
notify pgrst,'reload schema';
commit;
