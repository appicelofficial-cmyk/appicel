begin;
set local lock_timeout='5s';
do $campaign_preflight$ begin
 if (select count(*) from pg_attribute where attrelid in('public.cells'::regclass,'private.support_orders'::regclass) and attname in('currency','amount_minor') and not attisdropped)<>4
 or to_regprocedure('private.usd_sale_payload_valid(jsonb)') is null
 or to_regprocedure('private.reserve_checkout_cell_before_currency(jsonb,text,text,text,text,text,text)') is null
 or to_regprocedure('private.save_cell_payload_before_currency(jsonb,text,text)') is null
 or to_regprocedure('private.support_capture_snapshot_before_currency(jsonb,text)') is null
 then raise exception 'Apply the USD payment migration before the release campaign';end if;
end $campaign_preflight$;
create table if not exists private.release_campaign (
 id integer primary key check(id=1),enabled boolean not null default true,
 version integer not null default 0 check(version>=0),updated_at timestamptz not null default clock_timestamp()
);
insert into private.release_campaign(id) values(1) on conflict(id) do nothing;
create table if not exists private.release_campaign_history (
 version integer primary key check(version>0),enabled boolean not null,changed_at timestamptz not null
);
-- No cascading cell FK: deleting a post must not reset quota or idempotency.
create table if not exists private.release_campaign_posts (
 id uuid primary key default gen_random_uuid(),owner_hash text not null,ip_hash text not null,
 request_key text not null,cell_id text not null,campaign_version integer not null,
 created_at timestamptz not null default clock_timestamp(),unique(owner_hash,request_key)
);
create index if not exists release_campaign_posts_owner on private.release_campaign_posts(owner_hash,created_at);
create index if not exists release_campaign_posts_ip on private.release_campaign_posts(ip_hash,created_at);
alter table private.release_campaign enable row level security;
alter table private.release_campaign_history enable row level security;
alter table private.release_campaign_posts enable row level security;
revoke all on private.release_campaign,private.release_campaign_history,private.release_campaign_posts from public,anon,authenticated,service_role;

create or replace function public.release_campaign_state() returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('enabled',enabled,'version',version) from private.release_campaign where id=1;
$$;
create or replace function public.release_campaign_admin() returns jsonb language sql volatile security definer set search_path='' as $$
 select jsonb_build_object('enabled',c.enabled,'version',c.version,'updated_at',c.updated_at,'history',coalesce((
 select jsonb_agg(jsonb_build_object('enabled',h.enabled,'version',h.version,'changed_at',h.changed_at) order by h.version desc)
 from(select * from private.release_campaign_history order by version desc limit 10) h),'[]'::jsonb)) from private.release_campaign c where id=1;
$$;
create or replace function public.save_release_campaign(p_expected_version integer,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.release_campaign%rowtype;
begin
 if p_expected_version is null or p_expected_version<0 or p_enabled is null then raise exception 'Invalid campaign state';end if;
 select * into strict c from private.release_campaign where id=1 for update;
 if c.version<>p_expected_version then return jsonb_build_object('status','conflict');end if;
 if c.enabled is distinct from p_enabled then
  update private.release_campaign set enabled=p_enabled,version=version+1,updated_at=clock_timestamp() where id=1 returning * into c;
  insert into private.release_campaign_history values(c.version,c.enabled,c.updated_at);
 end if;
 return jsonb_build_object('status','saved','state',public.release_campaign_admin());
end $$;

create or replace function public.publish_release_cell(p_payload jsonb,p_owner_hash text,p_ip_hash text,p_request_key text,
 p_expected_version integer,p_password_hash text,p_salt text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.release_campaign%rowtype;s private.board_slots%rowtype;prior private.release_campaign_posts%rowtype;
 saved_id text;receipt uuid:=gen_random_uuid();t timestamptz;
begin
 if p_owner_hash is null or p_owner_hash!~'^[0-9a-f]{64}$' or p_ip_hash is null or p_ip_hash!~'^[0-9a-f]{64}$'
 or p_request_key is null or p_request_key!~'^[a-zA-Z0-9-]{16,80}$' then raise exception 'Invalid publication';end if;
 select * into strict c from private.release_campaign where id=1 for share;
 perform pg_advisory_xact_lock(hashtextextended('release-owner:'||p_owner_hash,0));
 perform pg_advisory_xact_lock(hashtextextended('release-ip:'||p_ip_hash,0));
 select * into prior from private.release_campaign_posts where owner_hash=p_owner_hash and request_key=p_request_key;
 if found then return jsonb_build_object('status','created','cell_id',prior.cell_id,'receipt_id',prior.id);end if;
 if not c.enabled or p_expected_version is distinct from c.version then return jsonb_build_object('status','pricing_changed');end if;
 if not coalesce(p_payload->>'plan_id'='normal_1d' and p_payload->>'currency'='usd'
  and (p_payload->>'amount_minor')::integer=0 and (p_payload->>'price_yen')::integer=0
  and (p_payload->>'rental_days')::integer=1 and (p_payload->>'is_premium')::boolean=false
  and (p_payload->>'comments_enabled')::boolean=true and nullif(p_payload->>'video_id','') is null
  and jsonb_typeof(p_payload->'images')='array' and jsonb_array_length(p_payload->'images') between 1 and 2
  and jsonb_typeof(p_payload->'links')='array' and jsonb_array_length(p_payload->'links')<=2,false)
 then raise exception 'Invalid free plan';end if;
 t:=clock_timestamp();
 if(select count(*) from private.release_campaign_posts where owner_hash=p_owner_hash and created_at>t-interval '24 hours')>=3
 or(select count(*) from private.release_campaign_posts where ip_hash=p_ip_hash and created_at>t-interval '24 hours')>=3
 then return jsonb_build_object('status','daily_limit');end if;
 if exists(select 1 from private.board_slots where owner_hash=p_owner_hash and hold_until>t) then return jsonb_build_object('status','owner_limit');end if;
 select * into strict s from private.board_slots where x=(p_payload->>'x')::integer and y=(p_payload->>'y')::integer for update;
 t:=clock_timestamp();
 if s.cell_expires_at>t or s.hold_until>t then return jsonb_build_object('status','busy');end if;
 if not private.check_editor(p_payload,p_owner_hash) then return jsonb_build_object('status','editing_conflict');end if;
 delete from private.cell_editors where slot_id=(p_payload->>'slot_id')::uuid;
 saved_id:=private.save_cell_payload(p_payload,p_password_hash,p_salt);
 insert into private.release_campaign_posts(id,owner_hash,ip_hash,request_key,cell_id,campaign_version) values(receipt,p_owner_hash,p_ip_hash,p_request_key,saved_id,c.version);
 -- Capture the same publication evidence as paid orders, without creating a
 -- payment/order or inventing a Stripe ID. The stored status explicitly says free.
 perform private.support_capture_snapshot(jsonb_build_object('id','free_'||receipt::text,'status','paid','cell_payload',p_payload,'finalized_cell_id',saved_id),'release_campaign');
 update private.support_orders set status='free',source='release_campaign' where order_id='free_'||receipt::text;
 update private.support_order_events set detail=detail||jsonb_build_object('status','free') where order_id='free_'||receipt::text;
 return jsonb_build_object('status','created','cell_id',saved_id,'receipt_id',receipt);
end $$;

-- Guard the paid path too: old tabs and in-flight requests cannot charge $1
-- after the campaign starts, or convert an expired free quote into a payment.
create or replace function public.reserve_checkout_cell(p_payload jsonb,p_owner_hash text,p_ip_hash text,p_request_key text,p_origin text,p_password_hash text,p_salt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.release_campaign%rowtype;
begin
 if exists(select 1 from public.pending_cell_orders where owner_hash=p_owner_hash and request_key=p_request_key and reservation_version=1) then
  return private.reserve_checkout_cell_before_currency(p_payload,p_owner_hash,p_ip_hash,p_request_key,p_origin,p_password_hash,p_salt);
 end if;
 if p_payload->>'plan_id'='normal_1d' then
  select * into strict c from private.release_campaign where id=1 for share;
  if c.enabled or (p_payload->>'release_campaign_version')::integer is distinct from c.version then return jsonb_build_object('status','pricing_changed');end if;
 end if;
 if not coalesce(private.usd_sale_payload_valid(p_payload),false) then raise exception 'Invalid sale plan';end if;
 return private.reserve_checkout_cell_before_currency(p_payload,p_owner_hash,p_ip_hash,p_request_key,p_origin,p_password_hash,p_salt);
end $$;
revoke all on function public.release_campaign_state(),public.release_campaign_admin(),public.save_release_campaign(integer,boolean),
 public.publish_release_cell(jsonb,text,text,text,integer,text,text),public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.release_campaign_state(),public.release_campaign_admin(),public.save_release_campaign(integer,boolean),
 public.publish_release_cell(jsonb,text,text,text,integer,text,text),public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;

select
 (select count(*)=3 from pg_class where oid in(to_regclass('private.release_campaign'),to_regclass('private.release_campaign_history'),to_regclass('private.release_campaign_posts'))) as tables_present,
 (select bool_and(relrowsecurity) from pg_class where oid in('private.release_campaign'::regclass,'private.release_campaign_history'::regclass,'private.release_campaign_posts'::regclass)) as private_rls_enabled,
 not exists(select 1 from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['private.release_campaign','private.release_campaign_history','private.release_campaign_posts']) t where has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE')) as direct_table_access_denied,
 not exists(select 1 from unnest(array['anon','authenticated']) r cross join unnest(array['public.release_campaign_state()','public.release_campaign_admin()','public.save_release_campaign(integer,boolean)','public.publish_release_cell(jsonb,text,text,text,integer,text,text)']) f where has_function_privilege(r,f,'EXECUTE')) as browser_rpc_denied,
 (select bool_and(has_function_privilege('service_role',f,'EXECUTE')) from unnest(array['public.release_campaign_state()','public.release_campaign_admin()','public.save_release_campaign(integer,boolean)','public.publish_release_cell(jsonb,text,text,text,integer,text,text)']) f) as service_rpc_allowed,
 (select bool_and(prosecdef and proconfig@>array['search_path=""']) from pg_proc where oid in('public.release_campaign_state()'::regprocedure,'public.release_campaign_admin()'::regprocedure,'public.save_release_campaign(integer,boolean)'::regprocedure,'public.publish_release_cell(jsonb,text,text,text,integer,text,text)'::regprocedure)) as rpc_definer_and_search_path,
 (select count(*)=1 from private.release_campaign where id=1) as singleton_present,
 (select enabled from private.release_campaign where id=1) as campaign_enabled,
 (select version from private.release_campaign where id=1) as current_version;
