begin;
alter table private.board_slots add column slot_id uuid not null default gen_random_uuid();
create unique index board_slots_slot_id_idx on private.board_slots(slot_id);
create table private.cell_editors (
 owner_hash text primary key, slot_id uuid not null unique references private.board_slots(slot_id),
 token uuid not null, started_at timestamptz not null, expires_at timestamptz not null
);
alter table private.cell_editors enable row level security;
revoke all on private.cell_editors from public,anon,authenticated,service_role;
create function public.edit_cell(p_slot_id uuid,p_owner_hash text,p_token uuid,p_release boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.board_slots%rowtype; e private.cell_editors%rowtype; t timestamptz;
begin
 if p_owner_hash is null or p_owner_hash !~ '^[0-9a-f]{64}$' or p_token is null then raise exception 'Invalid editor'; end if;
 -- Serialize browser-wide changes, then lock the destination slot like the write paths.
 perform pg_advisory_xact_lock(hashtextextended('edit-owner:'||p_owner_hash,0));
 select * into strict s from private.board_slots where slot_id=p_slot_id for update;
 t:=clock_timestamp();
 if p_release then
   delete from private.cell_editors where owner_hash=p_owner_hash and token=p_token and slot_id=p_slot_id;
   return jsonb_build_object('status','released');
 end if;
 if s.cell_expires_at>t or s.hold_until>t then return jsonb_build_object('status','busy'); end if;
 select * into e from private.cell_editors where owner_hash=p_owner_hash;
 if e.expires_at>t and e.token<>p_token then return jsonb_build_object('status','owner_limit'); end if;
 if e.token=p_token and e.started_at+interval '5 minutes'<=t then return jsonb_build_object('status','limit'); end if;
 delete from private.cell_editors where slot_id=p_slot_id and expires_at<=t and owner_hash<>p_owner_hash;
 if exists(select 1 from private.cell_editors where slot_id=p_slot_id and owner_hash<>p_owner_hash) then
   return jsonb_build_object('status','busy');
 end if;
 delete from private.cell_editors where owner_hash=p_owner_hash and (token<>p_token or slot_id<>p_slot_id);
 insert into private.cell_editors values(p_owner_hash,p_slot_id,p_token,t,t+interval '45 seconds')
 on conflict(owner_hash) do update set expires_at=least(t+interval '45 seconds',private.cell_editors.started_at+interval '5 minutes');
 return jsonb_build_object('status','editing','expires_at',(select expires_at from private.cell_editors where owner_hash=p_owner_hash));
end $$;
create function private.check_editor(p jsonb,owner text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if owner is null or owner !~ '^[0-9a-f]{64}$' then return false; end if;
 if not exists(select 1 from private.board_slots where slot_id=(p->>'slot_id')::uuid
   and x=(p->>'x')::integer and y=(p->>'y')::integer) then return false; end if;
 return not exists(select 1 from private.cell_editors where slot_id=(p->>'slot_id')::uuid
   and expires_at>clock_timestamp() and owner_hash<>owner);
end $$;
revoke all on function private.check_editor(jsonb,text) from public,anon,authenticated,service_role;
-- Remove the old free signature so stale application instances fail closed.
drop function public.save_free_cell(jsonb,text,text,text);
create or replace function public.save_free_cell(p_payload jsonb,p_ip_hash text,p_password_hash text,p_salt text,p_edit_owner text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.board_slots%rowtype; saved_id text; saved public.cells%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended('free-daily-ip:'||p_ip_hash,0));
  perform pg_advisory_xact_lock(hashtextextended('free-daily-viewer:'||(p_payload->>'viewer_id'),0));
  if (select count(*) from public.free_cell_posts where viewer_id=p_payload->>'viewer_id'
        and created_at>(clock_timestamp() at time zone 'UTC')-interval '24 hours')>=3
    or (select count(*) from public.free_cell_posts where ip_hash=p_ip_hash
        and created_at>(clock_timestamp() at time zone 'UTC')-interval '24 hours')>=3 then
    return jsonb_build_object('status','daily_limit');
  end if;
  select * into strict s from private.board_slots
    where x=(p_payload->>'x')::integer and y=(p_payload->>'y')::integer for update;
  if s.cell_expires_at>clock_timestamp() or s.hold_until>clock_timestamp() then
    return jsonb_build_object('status','busy');
  end if;
  if p_ip_hash !~ '^[0-9a-f]{64}$' or p_ip_hash is null
    or p_payload->>'plan_id'<>'normal_free_1d' then raise exception 'Invalid free post'; end if;
  if not private.check_editor(p_payload,p_edit_owner) then return jsonb_build_object('status','editing_conflict'); end if;
  delete from private.cell_editors where slot_id=(p_payload->>'slot_id')::uuid;
  saved_id:=private.save_cell_payload(p_payload,p_password_hash,p_salt);
  select * into strict saved from public.cells where id::text=saved_id;
  insert into public.free_cell_posts(viewer_id,ip_hash,cell_id,created_at)
    values(p_payload->>'viewer_id',p_ip_hash,saved.id,clock_timestamp() at time zone 'UTC');
  return jsonb_build_object('status','created','cell_id',saved_id);
end $$;
create or replace function public.reserve_checkout_cell(p_payload jsonb,p_owner_hash text,p_ip_hash text,
  p_request_key text,p_origin text,p_password_hash text,p_salt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.board_slots%rowtype; o public.pending_cell_orders%rowtype; t timestamptz; expiry timestamptz;
begin
  if p_owner_hash is null or p_owner_hash !~ '^[0-9a-f]{64}$'
    or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$'
    or p_request_key is null or p_request_key !~ '^[a-zA-Z0-9-]{16,80}$' then raise exception 'Invalid reservation'; end if;
  perform pg_advisory_xact_lock(hashtextextended('checkout-owner:'||p_owner_hash,0));
  perform pg_advisory_xact_lock(hashtextextended('checkout-ip:'||p_ip_hash,0));
  select * into o from public.pending_cell_orders where owner_hash=p_owner_hash and request_key=p_request_key and reservation_version=1;
  if found then return jsonb_build_object('status','existing','order',to_jsonb(o)); end if;
  t:=clock_timestamp();
  if exists(select 1 from private.board_slots where owner_hash=p_owner_hash and hold_until>t) then
    return jsonb_build_object('status','owner_limit');
  end if;
  if (select count(*) from private.board_slots where ip_hash=p_ip_hash and hold_until>t)>=5 then
    return jsonb_build_object('status','ip_limit');
  end if;
  select * into strict s from private.board_slots
    where x=(p_payload->>'x')::integer and y=(p_payload->>'y')::integer for update;
  t:=clock_timestamp();
  if s.cell_expires_at>t or s.hold_until>t then return jsonb_build_object('status','busy'); end if;
  if not private.check_editor(p_payload,p_owner_hash) then return jsonb_build_object('status','editing_conflict'); end if;
  delete from private.cell_editors where slot_id=(p_payload->>'slot_id')::uuid;
  -- Stripe requires at least 30 minutes at creation. Allow 60s to start creation,
  -- then keep an extra 60s DB safety margin after Stripe's fixed expiry.
  expiry:=to_timestamp(floor(extract(epoch from t))+1860);
  insert into public.pending_cell_orders(plan_id,status,cell_payload,password_hash,password_salt,
    reservation_version,owner_hash,request_key,checkout_origin,checkout_expires_at,hold_until,reservation_created_at)
    values(p_payload->>'plan_id','pending',p_payload,p_password_hash,p_salt,
      1,p_owner_hash,p_request_key,p_origin,expiry,expiry+interval '60 seconds',t) returning * into o;
  update private.board_slots set order_id=o.id::text,owner_hash=p_owner_hash,ip_hash=p_ip_hash,hold_until=o.hold_until
    where x=s.x and y=s.y;
  return jsonb_build_object('status','reserved','order',to_jsonb(o));
end $$;
create or replace function public.board_availability() returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('server_now',clock_timestamp(),
 'slots',(select jsonb_agg(jsonb_build_object('slot_id',slot_id,'x',x,'y',y)) from private.board_slots),
 'cells',coalesce((select jsonb_agg(jsonb_build_object('x',x,'y',y,'expires_at',cell_expires_at)) from private.board_slots where cell_expires_at>statement_timestamp()),'[]'::jsonb),
 'holds',coalesce((select jsonb_agg(jsonb_build_object('x',x,'y',y,'expires_at',hold_until)) from private.board_slots where hold_until>statement_timestamp() and (cell_expires_at is null or cell_expires_at<=statement_timestamp())),'[]'::jsonb),
 'editors',coalesce((select jsonb_agg(jsonb_build_object('x',s.x,'y',s.y,'expires_at',e.expires_at)) from private.cell_editors e join private.board_slots s using(slot_id) where e.expires_at>statement_timestamp() and (s.hold_until is null or s.hold_until<=statement_timestamp()) and (s.cell_expires_at is null or s.cell_expires_at<=statement_timestamp())),'[]'::jsonb));
$$;
revoke all on function public.edit_cell(uuid,text,uuid,boolean),public.save_free_cell(jsonb,text,text,text,text) from public,anon,authenticated;
grant execute on function public.edit_cell(uuid,text,uuid,boolean),public.save_free_cell(jsonb,text,text,text,text) to service_role;
notify pgrst, 'reload schema';
commit;
