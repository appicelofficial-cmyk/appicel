begin;
-- Requires 202612100001_support_monitoring.sql. No order/payment RPC changes.
create index support_orders_publication on private.support_orders(publication_start,publication_end) where status='paid';
create index display_observations_failures on private.display_observations(observed_at desc,id) where status='failed';
create table private.support_incidents(
 id uuid primary key default gen_random_uuid(),title text not null check(length(title) between 1 and 120),
 scope text not null check(scope in ('site','cell')),cell_id text,started_at timestamptz not null,ended_at timestamptz,
 status text not null check(status in ('investigating','watching','resolved')),note text not null default '' check(length(note)<=4000),
 observation_id uuid references private.display_observations(id),version integer not null default 1,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),
 check((scope='site' and cell_id is null) or (scope='cell' and cell_id is not null and cell_id ~ '^[A-Za-z0-9-]{1,128}$')),
 check(ended_at is null or ended_at>started_at),check(status<>'resolved' or ended_at is not null)
);
create index support_incidents_time on private.support_incidents(started_at desc,id);
create unique index support_incidents_observation on private.support_incidents(observation_id) where observation_id is not null;
alter table private.support_incidents enable row level security;
revoke all on private.support_incidents from public,anon,authenticated,service_role;

create table private.support_requests(
 id uuid primary key default gen_random_uuid(),order_id text not null references private.support_orders(order_id),
 incident_id uuid references private.support_incidents(id),source text not null check(source in ('email','incident_review')),
 reference text not null default '' check(length(reference)<=200),contact_email text check(length(contact_email)<=254),received_at timestamptz,
 status text not null default 'new' check(status in ('new','investigating','waiting_customer','refund_pending','resolved')),
 note text not null default '' check(length(note)<=4000),version integer not null default 1,
 created_at timestamptz not null default clock_timestamp(),updated_at timestamptz not null default clock_timestamp(),closed_at timestamptz,
 check(source<>'email' or (received_at is not null and length(btrim(reference))>0)),
 check(status<>'resolved' or length(btrim(note))>0)
);
create unique index support_requests_one_open_context on private.support_requests(order_id,coalesce(incident_id,'00000000-0000-0000-0000-000000000000'::uuid)) where status<>'resolved';
create index support_requests_queue on private.support_requests(created_at,id);
create index support_requests_order on private.support_requests(order_id,incident_id);
alter table private.support_requests enable row level security;
revoke all on private.support_requests from public,anon,authenticated,service_role;

create table private.support_desk_events(
 id bigint generated always as identity primary key,entity text not null check(entity in ('incident','request')),
 entity_id uuid not null,operation_key uuid not null,occurred_at timestamptz not null default clock_timestamp(),
 before_data jsonb,after_data jsonb not null
);
create index support_desk_events_entity on private.support_desk_events(entity,entity_id,id desc);
alter table private.support_desk_events enable row level security;
revoke all on private.support_desk_events from public,anon,authenticated,service_role;
create table private.support_desk_operations(key uuid primary key,action text not null,input_hash text not null,result jsonb not null,created_at timestamptz not null default clock_timestamp());
alter table private.support_desk_operations enable row level security;
revoke all on private.support_desk_operations from public,anon,authenticated,service_role;

create function private.support_desk_replay(p_key uuid,p_action text,p_input jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old private.support_desk_operations%rowtype; h text:=encode(sha256(convert_to(p_input::text,'UTF8')),'hex');
begin
 if p_key is null then raise exception 'Operation key required';end if;
 perform pg_advisory_xact_lock(hashtextextended('support-desk:'||p_key::text,0));
 select * into old from private.support_desk_operations where key=p_key;
 if found then if old.action<>p_action or old.input_hash<>h then raise exception 'Operation key mismatch';end if;return old.result;end if;
 return null;
end $$;
create function private.support_desk_complete(p_key uuid,p_action text,p_input jsonb,p_result jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 insert into private.support_desk_operations(key,action,input_hash,result) values(p_key,p_action,encode(sha256(convert_to(p_input::text,'UTF8')),'hex'),p_result);
 return p_result;
end $$;
revoke all on function private.support_desk_replay(uuid,text,jsonb),private.support_desk_complete(uuid,text,jsonb,jsonb) from public,anon,authenticated,service_role;

create function public.support_incident_save(p_id uuid,p_version integer,p_data jsonb,p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old private.support_incidents%rowtype;r private.support_incidents%rowtype;input jsonb:=jsonb_build_array(p_id,p_version,p_data);replay jsonb;
begin
 replay:=private.support_desk_replay(p_key,'incident_save',input);if replay is not null then return replay;end if;
 if jsonb_typeof(p_data) is distinct from 'object' or coalesce(length(btrim(p_data->>'title')),0) not between 1 and 120
  or coalesce(p_data->>'scope','') not in ('site','cell') or coalesce(p_data->>'status','') not in ('investigating','watching','resolved')
  or length(coalesce(p_data->>'note',''))>4000 or nullif(p_data->>'started_at','') is null then raise exception 'Invalid incident';end if;
 r.title:=btrim(p_data->>'title');r.scope:=p_data->>'scope';r.cell_id:=nullif(p_data->>'cell_id','');r.started_at:=(p_data->>'started_at')::timestamptz;
 r.ended_at:=nullif(p_data->>'ended_at','')::timestamptz;r.status:=p_data->>'status';r.note:=coalesce(p_data->>'note','');r.observation_id:=nullif(p_data->>'observation_id','')::uuid;
 if not isfinite(r.started_at) or r.started_at>clock_timestamp()+interval '1 minute' or (r.ended_at is not null and (not isfinite(r.ended_at) or r.ended_at>clock_timestamp()+interval '1 minute')) then raise exception 'Invalid incident time';end if;
 if p_id is null then
  if p_version is distinct from 0 then raise exception 'Invalid version';end if;
  insert into private.support_incidents(title,scope,cell_id,started_at,ended_at,status,note,observation_id) values(r.title,r.scope,r.cell_id,r.started_at,r.ended_at,r.status,r.note,r.observation_id) returning * into r;
 else
  select * into old from private.support_incidents where id=p_id for update;
  if not found or old.version is distinct from p_version then raise exception 'Changed incident' using errcode='40001';end if;
  update private.support_incidents set title=r.title,scope=r.scope,cell_id=r.cell_id,started_at=r.started_at,ended_at=r.ended_at,status=r.status,note=r.note,observation_id=r.observation_id,version=old.version+1,updated_at=clock_timestamp() where id=p_id returning * into r;
 end if;
 insert into private.support_desk_events(entity,entity_id,operation_key,before_data,after_data) values('incident',r.id,p_key,case when old.id is not null then to_jsonb(old) end,to_jsonb(r));
 return private.support_desk_complete(p_key,'incident_save',input,to_jsonb(r));
end $$;

create function public.support_incidents_list(p_cursor jsonb default null,p_limit integer default 40) returns jsonb
language plpgsql security definer set search_path='' as $$
declare items jsonb;more boolean;last_item jsonb;
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit';end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.started_at desc,q.id desc),'[]') into items from (
  select i.*,(select count(*) from private.support_requests r where r.incident_id=i.id) request_count,
   (select count(*) from private.support_requests r where r.incident_id=i.id and r.status<>'resolved') open_count
  from private.support_incidents i where p_cursor is null or (i.started_at,i.id)<((p_cursor->>'time')::timestamptz,(p_cursor->>'id')::uuid)
  order by i.started_at desc,i.id desc limit p_limit+1) q;
 more:=jsonb_array_length(items)>p_limit;
 select coalesce(jsonb_agg(value order by ord),'[]') into items from jsonb_array_elements(items) with ordinality x(value,ord) where ord<=p_limit;
 last_item:=items->(jsonb_array_length(items)-1);
 return jsonb_build_object('rows',items,'next_cursor',case when more then jsonb_build_object('time',last_item->>'started_at','id',last_item->>'id') end);
end $$;

create function public.support_monitor_failures(p_limit integer default 40) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid limit';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.observed_at desc,q.id desc) from (
  select o.id,o.target,o.observed_at,o.reason,o.http_status from private.display_observations o
  where o.status='failed' and o.observed_at>=clock_timestamp()-interval '30 days'
  order by o.observed_at desc,o.id desc limit p_limit) q),'[]');
end $$;

create function private.support_incident_orders(p_id uuid,p_as_of timestamptz) returns setof private.support_orders
language sql security definer set search_path='' as $$
 select h.* from private.support_orders h join private.support_incidents i on i.id=p_id
 where h.status='paid' and h.publication_start<least(coalesce(i.ended_at,p_as_of),p_as_of)
 and h.publication_end>i.started_at and (i.scope='site' or h.cell_id=i.cell_id);
$$;
revoke all on function private.support_incident_orders(uuid,timestamptz) from public,anon,authenticated,service_role;

create function public.support_incident_targets(p_id uuid,p_after text default null,p_limit integer default 50,p_status text default 'all',p_as_of timestamptz default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare at_time timestamptz:=coalesce(p_as_of,clock_timestamp());items jsonb;more boolean;total bigint;unknown_count bigint;last_item jsonb;i private.support_incidents%rowtype;
begin
 if p_limit is null or p_limit not between 1 and 100 or p_status is null or p_status not in ('all','none','new','investigating','waiting_customer','refund_pending','resolved') or not isfinite(at_time) or at_time>clock_timestamp()+interval '1 minute' then raise exception 'Invalid target query';end if;
 select * into i from private.support_incidents where id=p_id;if not found then raise exception 'Incident not found';end if;
 select count(*) into total from private.support_incident_orders(p_id,at_time);
 select count(*) into unknown_count from private.support_orders h where h.status='paid' and (h.publication_start is null or h.publication_end is null) and (i.scope='site' or h.cell_id=i.cell_id);
 select coalesce(jsonb_agg(to_jsonb(q) order by q.order_id),'[]') into items from (
  select h.order_id,h.title,h.x,h.y,h.amount_yen,h.stripe_session_id,h.cell_id,h.publication_start,h.publication_end,
   greatest(h.publication_start,i.started_at) overlap_from,least(h.publication_end,coalesce(i.ended_at,at_time),at_time) overlap_to,
   (select count(*) from private.support_requests all_r where all_r.order_id=h.order_id) all_request_count,
   case when r.id is not null then jsonb_build_object('id',r.id,'status',r.status,'version',r.version,'source',r.source,'incident_id',r.incident_id) end request
  from private.support_incident_orders(p_id,at_time) h
  left join lateral (select * from private.support_requests rr where rr.order_id=h.order_id and (rr.incident_id=p_id or (rr.incident_id is null and rr.status<>'resolved')) order by (rr.incident_id is not null) desc,(rr.status='resolved'),rr.updated_at desc,rr.id desc limit 1) r on true
  where (p_after is null or h.order_id>p_after) and (p_status='all' or (p_status='none' and r.id is null) or r.status=p_status)
  order by h.order_id limit p_limit+1) q;
 more:=jsonb_array_length(items)>p_limit;
 select coalesce(jsonb_agg(value order by ord),'[]') into items from jsonb_array_elements(items) with ordinality x(value,ord) where ord<=p_limit;
 last_item:=items->(jsonb_array_length(items)-1);
 return jsonb_build_object('incident',to_jsonb(i),'rows',items,'total_candidates',total,'unknown_period_orders',unknown_count,'as_of',at_time,'next_cursor',case when more then last_item->>'order_id' end);
end $$;

create function public.support_request_save(p_id uuid,p_version integer,p_data jsonb,p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare old private.support_requests%rowtype;r private.support_requests%rowtype;h private.support_orders%rowtype;existing_id uuid;
 input jsonb:=jsonb_build_array(p_id,p_version,p_data);replay jsonb;
begin
 replay:=private.support_desk_replay(p_key,'request_save',input);if replay is not null then return replay;end if;
 if jsonb_typeof(p_data) is distinct from 'object' or coalesce(p_data->>'source','') not in ('email','incident_review')
 or coalesce(p_data->>'status','') not in ('new','investigating','waiting_customer','refund_pending','resolved')
 or length(coalesce(p_data->>'reference',''))>200 or length(coalesce(p_data->>'note',''))>4000 then raise exception 'Invalid request';end if;
 r.order_id:=p_data->>'order_id';r.incident_id:=nullif(p_data->>'incident_id','')::uuid;r.source:=p_data->>'source';r.reference:=btrim(coalesce(p_data->>'reference',''));
 r.contact_email:=nullif(btrim(p_data->>'contact_email'),'');r.received_at:=nullif(p_data->>'received_at','')::timestamptz;r.status:=p_data->>'status';r.note:=coalesce(p_data->>'note','');
 if r.contact_email is not null and (length(r.contact_email)>254 or r.contact_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') then raise exception 'Invalid contact';end if;
 if r.received_at is not null and (not isfinite(r.received_at) or r.received_at>clock_timestamp()+interval '1 minute') then raise exception 'Invalid receipt time';end if;
 select * into h from private.support_orders where order_id=r.order_id;if not found then raise exception 'Order not found';end if;
 perform pg_advisory_xact_lock(hashtextextended('support-request:'||r.order_id,0));
 if p_id is null then
  if p_version is distinct from 0 then raise exception 'Invalid version';end if;
  select id into existing_id from private.support_requests where order_id=r.order_id and (
   (status<>'resolved' and (incident_id is not distinct from r.incident_id or incident_id is null or r.incident_id is null))
   or (incident_id is not distinct from r.incident_id and source='email' and r.source='email' and reference=r.reference and contact_email is not distinct from r.contact_email)) order by updated_at desc limit 1;
  if found then return private.support_desk_complete(p_key,'request_save',input,jsonb_build_object('duplicate',true,'id',existing_id));end if;
  insert into private.support_requests(order_id,incident_id,source,reference,contact_email,received_at,status,note,closed_at)
  values(r.order_id,r.incident_id,r.source,r.reference,r.contact_email,r.received_at,r.status,r.note,case when r.status='resolved' then clock_timestamp() end) returning * into r;
 else
  select * into old from private.support_requests where id=p_id for update;
  if not found or old.version is distinct from p_version then raise exception 'Changed request' using errcode='40001';end if;
  if old.order_id<>r.order_id then raise exception 'Order cannot change';end if;
  update private.support_requests set incident_id=r.incident_id,source=r.source,reference=r.reference,contact_email=r.contact_email,received_at=r.received_at,status=r.status,note=r.note,
   closed_at=case when r.status='resolved' then coalesce(old.closed_at,clock_timestamp()) end,version=old.version+1,updated_at=clock_timestamp() where id=p_id returning * into r;
 end if;
 insert into private.support_desk_events(entity,entity_id,operation_key,before_data,after_data) values('request',r.id,p_key,case when old.id is not null then to_jsonb(old) end,to_jsonb(r));
 return private.support_desk_complete(p_key,'request_save',input,jsonb_build_object('duplicate',false,'request',to_jsonb(r)));
end $$;

create function public.support_requests_list(p_filter jsonb default '{}',p_cursor jsonb default null,p_limit integer default 50) returns jsonb
language plpgsql security definer set search_path='' as $$
declare items jsonb;more boolean;last_item jsonb;counts jsonb;status_filter text:=coalesce(p_filter->>'status','open');needle text:=lower(btrim(coalesce(p_filter->>'search','')));incident uuid:=nullif(p_filter->>'incident_id','')::uuid;
begin
 if p_limit is null or p_limit not between 1 and 100 or length(needle)>160 or status_filter not in ('all','open','new','investigating','waiting_customer','refund_pending','resolved') then raise exception 'Invalid queue query';end if;
 select coalesce(jsonb_object_agg(s,n),'{}') into counts from (select r.status s,count(*) n from private.support_requests r where incident is null or r.incident_id=incident group by r.status) q;
 select coalesce(jsonb_agg(to_jsonb(q)-'note' order by q.created_at,q.id),'[]') into items from (
  select r.*,h.title,h.stripe_session_id,h.status order_status,i.title incident_title
  from private.support_requests r join private.support_orders h on h.order_id=r.order_id left join private.support_incidents i on i.id=r.incident_id
  where (incident is null or r.incident_id=incident) and (status_filter='all' or (status_filter='open' and r.status<>'resolved') or r.status=status_filter)
   and (needle='' or position(needle in lower(concat_ws(' ',r.reference,r.contact_email,r.order_id,h.title)))>0)
   and (p_cursor is null or (r.created_at,r.id)>((p_cursor->>'time')::timestamptz,(p_cursor->>'id')::uuid))
  order by r.created_at,r.id limit p_limit+1) q;
 more:=jsonb_array_length(items)>p_limit;
 select coalesce(jsonb_agg(value order by ord),'[]') into items from jsonb_array_elements(items) with ordinality x(value,ord) where ord<=p_limit;
 last_item:=items->(jsonb_array_length(items)-1);
 return jsonb_build_object('rows',items,'counts',counts,'next_cursor',case when more then jsonb_build_object('time',last_item->>'created_at','id',last_item->>'id') end);
end $$;

create function public.support_request_detail(p_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare r private.support_requests%rowtype;events jsonb;
begin
 select * into r from private.support_requests where id=p_id;if not found then raise exception 'Request not found';end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.id desc),'[]') into events from (select * from private.support_desk_events e where e.entity='request' and e.entity_id=p_id order by e.id desc limit 101) q;
 return jsonb_build_object('request',to_jsonb(r),'order',(select jsonb_build_object('title',h.title,'stripe_session_id',h.stripe_session_id,'status',h.status,'publication_start',h.publication_start,'publication_end',h.publication_end) from private.support_orders h where h.order_id=r.order_id),
  'events',events,'events_truncated',jsonb_array_length(events)>100);
end $$;

create function public.support_request_bulk(p_items jsonb,p_status text,p_note text,p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare input jsonb:=jsonb_build_array(p_items,p_status,p_note);replay jsonb;x jsonb;old private.support_requests%rowtype;r private.support_requests%rowtype;result jsonb:='[]';
begin
 replay:=private.support_desk_replay(p_key,'request_bulk',input);if replay is not null then return replay;end if;
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 100
 or (select count(distinct value->>'id') from jsonb_array_elements(p_items))<>jsonb_array_length(p_items)
 or p_status not in ('new','investigating','waiting_customer','refund_pending','resolved') or p_status is null
 or length(coalesce(p_note,''))>1000 or (p_status='resolved' and length(btrim(coalesce(p_note,'')))=0) then raise exception 'Invalid bulk change';end if;
 for x in select value from jsonb_array_elements(p_items) order by value->>'id' loop
  select * into old from private.support_requests where id=(x->>'id')::uuid for update;
  if not found or old.version is distinct from (x->>'version')::integer then raise exception 'Changed request' using errcode='40001';end if;
  if length(old.note)+length(coalesce(p_note,''))+2>4000 then raise exception 'Note too long';end if;
  update private.support_requests set status=p_status,note=case when coalesce(p_note,'')='' then note else concat_ws(E'\n',nullif(note,''),p_note) end,
   closed_at=case when p_status='resolved' then coalesce(closed_at,clock_timestamp()) end,version=version+1,updated_at=clock_timestamp() where id=old.id returning * into r;
  insert into private.support_desk_events(entity,entity_id,operation_key,before_data,after_data) values('request',r.id,p_key,to_jsonb(old),to_jsonb(r));result:=result||jsonb_build_array(jsonb_build_object('id',r.id,'version',r.version));
 end loop;
 return private.support_desk_complete(p_key,'request_bulk',input,jsonb_build_object('updated',result));
end $$;

create function public.support_start_incident_review(p_id uuid,p_order_ids text[],p_key uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare input jsonb:=jsonb_build_array(p_id,p_order_ids);replay jsonb;order_key text;r private.support_requests%rowtype;existing_id uuid;created integer:=0;skipped integer:=0;
begin
 replay:=private.support_desk_replay(p_key,'start_review',input);if replay is not null then return replay;end if;
 if cardinality(p_order_ids) not between 1 and 100 or cardinality(p_order_ids) is null or (select count(distinct x) from unnest(p_order_ids) x)<>cardinality(p_order_ids) then raise exception 'Invalid orders';end if;
 if (select count(*) from private.support_incident_orders(p_id,clock_timestamp()) h where h.order_id=any(p_order_ids))<>cardinality(p_order_ids) then raise exception 'Orders outside incident';end if;
 for order_key in select x from unnest(p_order_ids) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('support-request:'||order_key,0));
  -- Never reopen or duplicate a completed review when the list is selected again.
  select id into existing_id from private.support_requests where order_id=order_key and (incident_id=p_id or (incident_id is null and status<>'resolved')) limit 1;
  if found then skipped:=skipped+1;continue;end if;
  insert into private.support_requests(order_id,incident_id,source,reference) values(order_key,p_id,'incident_review','障害対象の確認') returning * into r;
  insert into private.support_desk_events(entity,entity_id,operation_key,after_data) values('request',r.id,p_key,to_jsonb(r));created:=created+1;
 end loop;
 return private.support_desk_complete(p_key,'start_review',input,jsonb_build_object('created',created,'skipped',skipped));
end $$;

do $$ declare f text;begin
 foreach f in array array['support_incident_save(uuid,integer,jsonb,uuid)','support_incidents_list(jsonb,integer)','support_monitor_failures(integer)',
 'support_incident_targets(uuid,text,integer,text,timestamp with time zone)','support_request_save(uuid,integer,jsonb,uuid)',
 'support_requests_list(jsonb,jsonb,integer)','support_request_detail(uuid)','support_request_bulk(jsonb,text,text,uuid)','support_start_incident_review(uuid,text[],uuid)'] loop
  execute format('revoke all on function public.%s from public,anon,authenticated',f);execute format('grant execute on function public.%s to service_role',f);
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
