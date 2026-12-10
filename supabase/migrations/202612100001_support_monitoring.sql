begin;
create schema if not exists private;
revoke all on schema private from public,anon,authenticated;

create table private.support_orders (
 order_id text primary key, stripe_session_id text, stripe_payment_intent text,
 status text not null, title text, x integer, y integer, amount_yen integer, rental_days integer,
 cell_id text, image_url text, image_urls jsonb not null default '[]', has_video boolean not null default false,
 publication_start timestamptz, publication_end timestamptz,
 source text not null, recorded_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(), order_deleted_at timestamptz
);
create index support_orders_session on private.support_orders(stripe_session_id);
create index support_orders_cell on private.support_orders(cell_id);
create table private.support_order_events (
 id bigint generated always as identity primary key, order_id text not null,
 cell_id text, kind text not null, occurred_at timestamptz not null default clock_timestamp(), detail jsonb not null default '{}'
);
create index support_order_events_order on private.support_order_events(order_id,occurred_at);
create table private.display_monitor_state (
 id integer primary key check(id=1), origin text, token_hash text,
 installed_at timestamptz not null default clock_timestamp(), last_observed_at timestamptz, last_received_at timestamptz
);
insert into private.display_monitor_state(id) values(1);
create table private.display_observations (
 id uuid primary key, target text not null check(target='site' or target ~ '^cell:[A-Za-z0-9-]{1,128}$'),
 observed_at timestamptz not null, received_at timestamptz not null default clock_timestamp(),
 status text not null check(status in ('ok','failed','unknown')),
 reason text not null check(reason in ('healthy','site_http','site_dom','board_api','cell_missing','image_http','image_type','video_api','video_http','video_thumbnail','timeout','observer_error','probe_budget','manifest_unavailable')),
 http_status integer check(http_status between 100 and 599), elapsed_ms integer check(elapsed_ms between 0 and 600000)
);
create index display_observations_target_time on private.display_observations(target,observed_at);
create table private.display_target_state(target text primary key,status text not null,reason text not null,last_observed_at timestamptz not null);
create table private.support_login_attempts(ip_hash text not null,attempted_at timestamptz not null default clock_timestamp());
create index support_login_attempts_time on private.support_login_attempts(ip_hash,attempted_at);

do $$ declare t text; begin
 foreach t in array array['support_orders','support_order_events','display_monitor_state','display_observations','display_target_state','support_login_attempts'] loop
  execute format('alter table private.%I enable row level security',t);
  execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);
 end loop;
end $$;

create function private.support_capture_snapshot(o jsonb,p_source text) returns void
language plpgsql security definer set search_path='' as $$
declare p jsonb:=coalesce(o->'cell_payload','{}'); c public.cells%rowtype; end_at timestamptz; start_at timestamptz; media jsonb:='[]';
 d integer; previous_status text;
begin
 if nullif(o->>'id','') is null then return; end if;
 if (p->>'rental_days') ~ '^[0-9]{1,3}$' then d:=(p->>'rental_days')::integer; end if;
 if o->>'status'='paid' and nullif(o->>'finalized_cell_id','') is not null then
  select * into c from public.cells where id::text=o->>'finalized_cell_id';
  if found then
   end_at:=c.expires_at at time zone 'UTC';
   if d between 1 and 365 then start_at:=end_at-interval '24 hours'*d; end if;
   select coalesce(jsonb_agg(distinct u),'[]'::jsonb) into media from (
    select c.image_url u union select p->>'original_image_url'
    union select coalesce(i->>'original_image_url',i->>'image_url') from jsonb_array_elements(case when jsonb_typeof(p->'images')='array' then p->'images' else '[]'::jsonb end) i limit 12
   ) urls where u is not null and length(u)>0;
  end if;
 end if;
 select status into previous_status from private.support_orders where order_id=o->>'id';
 insert into private.support_orders(order_id,stripe_session_id,stripe_payment_intent,status,title,x,y,amount_yen,rental_days,
  cell_id,image_url,image_urls,has_video,publication_start,publication_end,source)
 values(o->>'id',o->>'stripe_session_id',o->>'stripe_payment_intent',coalesce(o->>'status','unknown'),left(p->>'title',200),
  case when (p->>'x') ~ '^([0-9]|[12][0-9]|3[01])$' then (p->>'x')::integer end,
  case when (p->>'y') ~ '^([0-9]|[12][0-9]|3[01])$' then (p->>'y')::integer end,
  case when (p->>'price_yen') ~ '^[0-9]{1,8}$' then (p->>'price_yen')::integer end,d,
  o->>'finalized_cell_id',c.image_url,media,coalesce((to_jsonb(c)->>'has_video')::boolean,false),start_at,end_at,p_source)
 on conflict(order_id) do update set stripe_session_id=coalesce(excluded.stripe_session_id,support_orders.stripe_session_id),
  stripe_payment_intent=coalesce(excluded.stripe_payment_intent,support_orders.stripe_payment_intent),status=excluded.status,
  cell_id=coalesce(support_orders.cell_id,excluded.cell_id),image_url=coalesce(support_orders.image_url,excluded.image_url),
  image_urls=case when support_orders.image_urls='[]'::jsonb then excluded.image_urls else support_orders.image_urls end,
  has_video=support_orders.has_video or excluded.has_video,
  publication_start=coalesce(support_orders.publication_start,excluded.publication_start),
  publication_end=coalesce(support_orders.publication_end,excluded.publication_end),
  source=case when support_orders.publication_start is null and excluded.publication_start is not null then excluded.source else support_orders.source end,
  updated_at=clock_timestamp();
 if previous_status is distinct from o->>'status' then
  insert into private.support_order_events(order_id,cell_id,kind,detail)
   values(o->>'id',o->>'finalized_cell_id',case when p_source='backfill' then 'backfill' else 'order_state' end,
    jsonb_build_object('status',o->>'status','publication_start',start_at,'publication_end',end_at));
 end if;
end $$;
revoke all on function private.support_capture_snapshot(jsonb,text) from public,anon,authenticated,service_role;

create function private.support_capture_order() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='DELETE' then
  perform private.support_capture_snapshot(to_jsonb(OLD),'order_trigger');
  update private.support_orders set order_deleted_at=clock_timestamp() where order_id=OLD.id::text;
  insert into private.support_order_events(order_id,cell_id,kind) values(OLD.id::text,to_jsonb(OLD)->>'finalized_cell_id','order_removed');
  return OLD;
 end if;
 perform private.support_capture_snapshot(to_jsonb(NEW),'order_trigger');return NEW;
end $$;
revoke all on function private.support_capture_order() from public,anon,authenticated,service_role;
create trigger support_capture_order after insert or update or delete on public.pending_cell_orders for each row execute function private.support_capture_order();

create function private.support_capture_cell_change() returns trigger language plpgsql security definer set search_path='' as $$
declare r record; c jsonb;
begin
 c:=case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
 if TG_OP='UPDATE' and (to_jsonb(OLD)-array['views','view_count','updated_at'])=(to_jsonb(NEW)-array['views','view_count','updated_at']) then return NEW;end if;
 for r in select order_id from private.support_orders where cell_id=c->>'id' loop
  insert into private.support_order_events(order_id,cell_id,kind,detail)
   values(r.order_id,c->>'id',case TG_OP when 'DELETE' then 'cell_removed' when 'INSERT' then 'cell_restored' else 'cell_changed' end,
    jsonb_build_object('expires_at',c->>'expires_at'));
 end loop;
 if TG_OP='DELETE' then return OLD; end if;return NEW;
end $$;
revoke all on function private.support_capture_cell_change() from public,anon,authenticated,service_role;
create trigger support_capture_cell_change after insert or update or delete on public.cells for each row execute function private.support_capture_cell_change();
do $$ declare o record; begin
 for o in select * from public.pending_cell_orders loop perform private.support_capture_snapshot(to_jsonb(o),'backfill');end loop;
end $$;

create function private.support_check_monitor_token(p_token text) returns void language plpgsql security definer set search_path='' as $$
begin
 if p_token is null or length(p_token)<43 or length(p_token)>128 or p_token !~ '^[A-Za-z0-9_-]+$'
  or (select token_hash from private.display_monitor_state where id=1) is distinct from encode(sha256(convert_to(p_token,'UTF8')),'hex') then raise exception 'Monitor authentication required';end if;
end $$;
revoke all on function private.support_check_monitor_token(text) from public,anon,authenticated,service_role;
create function public.support_monitor_settings() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('configured',token_hash is not null,'origin',origin,'installed_at',installed_at,'last_observed_at',last_observed_at,'last_received_at',last_received_at) from private.display_monitor_state where id=1;
$$;
create function public.support_configure_monitor(p_token_hash text,p_replace boolean default false) returns boolean language plpgsql security definer set search_path='' as $$
declare current_hash text;
begin
 if p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid token hash';end if;
 select token_hash into current_hash from private.display_monitor_state where id=1 for update;
 if current_hash is not null and not coalesce(p_replace,false) then raise exception 'Already configured';end if;
 update private.display_monitor_state set token_hash=p_token_hash where id=1;return true;
end $$;
create function public.support_monitor_manifest(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform private.support_check_monitor_token(p_token);
 return jsonb_build_object('installed_at',(select installed_at from private.display_monitor_state where id=1),'server_now',clock_timestamp(),'truncated',(select count(*)>4096 from private.support_orders where cell_id is not null and publication_end>clock_timestamp()),
  'posts',coalesce((select jsonb_agg(jsonb_build_object('id',h.cell_id,'x',h.x,'y',h.y,'expires_at',h.publication_end,
   'image_url',coalesce(c.image_url,h.image_url),'image_urls',case when c.id is null then h.image_urls else
    (select coalesce(jsonb_agg(distinct u),'[]'::jsonb) from (select c.image_url u union select to_jsonb(c)->>'original_image_url'
     union select coalesce(i.original_image_url,i.image_url) from public.cell_images i where i.cell_id=c.id) images where u is not null) end,
   'has_video',case when c.id is null then h.has_video else coalesce((to_jsonb(c)->>'has_video')::boolean,false) end)) from (select * from private.support_orders
   where cell_id is not null and publication_end>clock_timestamp() order by publication_end desc limit 4096) h left join public.cells c on c.id::text=h.cell_id),'[]'::jsonb));
end;
$$;

create function public.support_record_observations(p_origin text,p_samples jsonb,p_token text) returns integer
language plpgsql security definer set search_path='' as $$
declare s jsonb; existing_origin text; inserted integer:=0; changed integer; previous private.display_target_state%rowtype; last_time timestamptz;
begin
 perform private.support_check_monitor_token(p_token);
 if p_origin is null or length(p_origin)>200 or p_origin !~ '^https?://[A-Za-z0-9.:-]+$'
  or jsonb_typeof(p_samples) is distinct from 'array' or jsonb_array_length(p_samples) not between 1 and 5000 then raise exception 'Invalid observations';end if;
 if (select count(*) from jsonb_array_elements(p_samples) x where x->>'target'='site')<>1
  or (select count(distinct x->>'target') from jsonb_array_elements(p_samples) x)<>jsonb_array_length(p_samples) then raise exception 'Invalid targets';end if;
 select origin into existing_origin from private.display_monitor_state where id=1 for update;
 if existing_origin is not null and existing_origin<>p_origin then raise exception 'Monitor origin mismatch';end if;
 if exists(select 1 from jsonb_array_elements(p_samples) x where x->>'target'='site' and exists(select 1 from private.display_observations d where d.id=(x->>'id')::uuid)) then return 0;end if;
 for s in select value from jsonb_array_elements(p_samples) loop
  if s->>'id' is null or s->>'target' is null or not (s->>'target'='site' or s->>'target' ~ '^cell:[A-Za-z0-9-]{1,128}$')
   or coalesce(s->>'status','') not in ('ok','failed','unknown')
   or coalesce(s->>'reason','') not in ('healthy','site_http','site_dom','board_api','cell_missing','image_http','image_type','video_api','video_http','video_thumbnail','timeout','observer_error','probe_budget','manifest_unavailable')
   or (s->>'http_status' is not null and (s->>'http_status')::integer not between 100 and 599)
   or (s->>'elapsed_ms' is not null and (s->>'elapsed_ms')::integer not between 0 and 600000)
   or s->>'observed_at' is null or (s->>'observed_at')::timestamptz>clock_timestamp()+interval '1 minute'
   or (s->>'observed_at')::timestamptz<clock_timestamp()-interval '90 days' then raise exception 'Invalid observation time';end if;
  select * into previous from private.display_target_state where target=s->>'target';
  if s->>'target'='site' or previous.target is null or previous.status is distinct from s->>'status' or previous.reason is distinct from s->>'reason'
   or (s->>'observed_at')::timestamptz-previous.last_observed_at>interval '10 minutes' or (s->>'observed_at')::timestamptz<previous.last_observed_at then
   insert into private.display_observations(id,target,observed_at,status,reason,http_status,elapsed_ms)
   values((s->>'id')::uuid,s->>'target',(s->>'observed_at')::timestamptz,s->>'status',s->>'reason',
    (s->>'http_status')::integer,(s->>'elapsed_ms')::integer) on conflict(id) do nothing;
   get diagnostics changed=row_count;inserted:=inserted+changed;
  end if;
  insert into private.display_target_state(target,status,reason,last_observed_at) values(s->>'target',s->>'status',s->>'reason',(s->>'observed_at')::timestamptz)
   on conflict(target) do update set status=excluded.status,reason=excluded.reason,last_observed_at=excluded.last_observed_at
   where excluded.last_observed_at>display_target_state.last_observed_at;
  last_time:=greatest(last_time,(s->>'observed_at')::timestamptz);
 end loop;
 update private.display_monitor_state set origin=p_origin,
  last_observed_at=greatest(last_observed_at,last_time),last_received_at=clock_timestamp() where id=1;
 return inserted;
end $$;

create function public.support_order_details(p_order_ids text[]) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if cardinality(p_order_ids)>30 or cardinality(p_order_ids) is null then raise exception 'Invalid orders';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('order_id',q.id,'history',to_jsonb(h),
  'current',case when o.id is not null then jsonb_build_object('status',o.status,'cell_id',o.finalized_cell_id,
   'refund_id',to_jsonb(o)->>'refund_id','refund_status',to_jsonb(o)->>'refund_status','error',to_jsonb(o)->>'error_message',
   'stripe_session_id',to_jsonb(o)->>'stripe_session_id','stripe_payment_intent',to_jsonb(o)->>'stripe_payment_intent') end,
  'cell',case when c.id is not null then jsonb_build_object('id',c.id,'x',c.x,'y',c.y,'title',c.title,'expires_at',c.expires_at at time zone 'UTC') end))
  from unnest(p_order_ids) q(id) left join private.support_orders h on h.order_id=q.id
  left join public.pending_cell_orders o on o.id::text=q.id left join public.cells c on c.id::text=coalesce(h.cell_id,o.finalized_cell_id)), '[]'::jsonb);
end $$;

create function public.support_case_evidence(p_order_id text) returns jsonb language plpgsql security definer set search_path='' as $$
declare h private.support_orders%rowtype;
begin
 select * into h from private.support_orders where order_id=p_order_id;
 return jsonb_build_object('monitor',public.support_monitor_settings(),
  'events',coalesce((select jsonb_agg(to_jsonb(e) order by e.occurred_at) from private.support_order_events e where e.order_id=p_order_id),'[]'::jsonb),
  'observations',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'target',s.target,'observed_at',s.observed_at,'received_at',s.received_at,
   'status',s.status,'reason',s.reason,'http_status',s.http_status) order by s.observed_at)
   from private.display_observations s where (s.target='site' or s.target='cell:'||h.cell_id)
   and (s.observed_at>=h.publication_start-interval '10 minutes' or s.id=(select old.id from private.display_observations old
    where old.target='cell:'||h.cell_id and old.observed_at<h.publication_start-interval '10 minutes' order by old.observed_at desc limit 1))
   and s.observed_at<=least(h.publication_end,clock_timestamp())+interval '10 minutes'),'[]'::jsonb));
end $$;

create function public.consume_support_login_attempt(p_ip_hash text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare attempts integer; oldest timestamptz;
begin
 if p_ip_hash is null or p_ip_hash !~ '^[a-f0-9]{64}$' then raise exception 'Invalid identifier';end if;
 perform pg_advisory_xact_lock(hashtextextended('support-login:'||p_ip_hash,0));
 delete from private.support_login_attempts where attempted_at<clock_timestamp()-interval '15 minutes';
 select count(*),min(attempted_at) into attempts,oldest from private.support_login_attempts where ip_hash=p_ip_hash;
 if attempts>=5 then return jsonb_build_object('allowed',false,'retry_after',greatest(1,ceil(extract(epoch from oldest+interval '15 minutes'-clock_timestamp()))));end if;
 insert into private.support_login_attempts(ip_hash) values(p_ip_hash);
 return jsonb_build_object('allowed',true,'retry_after',0);
end $$;

do $$ declare f text; begin
 foreach f in array array['support_monitor_manifest(text)','support_record_observations(text,jsonb,text)','support_monitor_settings()','support_configure_monitor(text,boolean)','support_order_details(text[])','support_case_evidence(text)','consume_support_login_attempt(text)'] loop
  execute format('revoke all on function public.%s from public,anon,authenticated',f);
  execute format('grant execute on function public.%s to service_role',f);
 end loop;
end $$;
grant execute on function public.support_monitor_manifest(text),public.support_record_observations(text,jsonb,text) to anon;
notify pgrst,'reload schema';
commit;
