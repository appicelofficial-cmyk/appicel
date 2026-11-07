begin;

-- Legacy timestamp-without-zone values are UTC wall time (old JS wrote ISO UTC).
-- Do not rely on the migration caller's or PostgREST session's TimeZone.
do $$ begin
  if (select atttypid from pg_attribute where attrelid='public.cells'::regclass
      and attname='expires_at' and not attisdropped) is distinct from 'timestamp without time zone'::regtype
    or (select atttypid from pg_attribute where attrelid='public.free_cell_posts'::regclass
      and attname='created_at' and not attisdropped) is distinct from 'timestamp without time zone'::regtype then
    raise exception 'Expected UTC timestamp-without-zone legacy columns; review schema';
  end if;
end $$;

-- Stop on inconsistent legacy data; never silently delete active posts.
lock table public.cells in share row exclusive mode;
do $$ begin
  if exists (select 1 from public.cells where (expires_at at time zone 'UTC') > clock_timestamp()
    group by x,y having count(*) > 1)
    or exists (select 1 from public.cells where (expires_at at time zone 'UTC') > clock_timestamp()
      and (x is null or y is null or x < 0 or x > 31 or y < 0 or y > 31)) then
    raise exception 'Resolve active duplicate/out-of-board coordinates before migration';
  end if;
end $$;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table private.board_slots (
  x integer not null check (x between 0 and 31),
  y integer not null check (y between 0 and 31),
  cell_id text,
  cell_expires_at timestamptz,
  order_id text,
  owner_hash text,
  ip_hash text,
  hold_until timestamptz,
  primary key (x,y)
);
insert into private.board_slots(x,y) select x,y from generate_series(0,31) x cross join generate_series(0,31) y;
update private.board_slots s set cell_id=c.id::text,cell_expires_at=c.expires_at at time zone 'UTC'
  from public.cells c where c.x=s.x and c.y=s.y and (c.expires_at at time zone 'UTC')>clock_timestamp();
create index board_slots_owner_idx on private.board_slots(owner_hash,hold_until);
create index board_slots_ip_idx on private.board_slots(ip_hash,hold_until);
alter table private.board_slots enable row level security;
revoke all on private.board_slots from public,anon,authenticated,service_role;

alter table public.pending_cell_orders
  add column reservation_version integer,
  add column owner_hash text,
  add column request_key text,
  add column checkout_origin text,
  add column checkout_expires_at timestamptz,
  add column hold_until timestamptz,
  add column reservation_created_at timestamptz,
  add column finalized_cell_id text;
create unique index pending_orders_owner_request_idx
  on public.pending_cell_orders(owner_hash,request_key) where reservation_version=1;
-- No public order access, including pre-existing column grants.
alter table public.pending_cell_orders enable row level security;
revoke all on public.pending_cell_orders from public,anon,authenticated;
do $$ declare cols text; begin
  select string_agg(quote_ident(attname),',') into cols from pg_attribute
    where attrelid='public.pending_cell_orders'::regclass and attnum>0 and not attisdropped;
  execute format('revoke select (%s), insert (%s), update (%s), references (%s) on public.pending_cell_orders from public,anon,authenticated',cols,cols,cols,cols);
end $$;

-- Every cell write, including old API instances, participates in the same row lock.
create function private.guard_cell_coordinate() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if TG_OP='DELETE' then
    update private.board_slots set cell_id=null,cell_expires_at=null
      where x=OLD.x and y=OLD.y and cell_id=OLD.id::text;
    return OLD;
  end if;
  if NEW.x is null or NEW.y is null or NEW.x<0 or NEW.x>31 or NEW.y<0 or NEW.y>31 then
    raise exception 'Invalid board coordinate';
  end if;
  if TG_OP='UPDATE' and (OLD.x<>NEW.x or OLD.y<>NEW.y) then
    update private.board_slots set cell_id=null,cell_expires_at=null
      where x=OLD.x and y=OLD.y and cell_id=OLD.id::text;
  end if;
  if (NEW.expires_at at time zone 'UTC')>clock_timestamp() then
    update private.board_slots set cell_id=NEW.id::text,cell_expires_at=NEW.expires_at at time zone 'UTC'
      where x=NEW.x and y=NEW.y
        and (cell_expires_at is null or cell_expires_at<=clock_timestamp() or cell_id=NEW.id::text)
        and (hold_until is null or hold_until<=clock_timestamp());
    if not found then raise exception 'Coordinate occupied'; end if;
  else
    update private.board_slots set cell_id=null,cell_expires_at=null
      where x=NEW.x and y=NEW.y and cell_id=NEW.id::text;
  end if;
  return NEW;
end $$;
create trigger cells_coordinate_guard before insert or update or delete on public.cells
  for each row execute function private.guard_cell_coordinate();
revoke all on function private.guard_cell_coordinate() from public,anon,authenticated,service_role;
-- Browser writes could otherwise bypass server validation and daily limits.
revoke insert,update on public.cells from public,anon,authenticated;
do $$ declare cols text; begin
  select string_agg(quote_ident(attname),',') into cols from pg_attribute
    where attrelid='public.cells'::regclass and attnum>0 and not attisdropped;
  execute format('revoke insert (%s), update (%s) on public.cells from public,anon,authenticated',cols,cols);
end $$;

create function private.save_cell_payload(p jsonb,p_password_hash text,p_salt text) returns text
language plpgsql security definer set search_path='' as $$
declare v public.cells%rowtype; saved public.cells%rowtype;
begin
  v:=jsonb_populate_record(null::public.cells,p);
  delete from public.cells where x=v.x and y=v.y and (expires_at at time zone 'UTC')<=clock_timestamp();
  insert into public.cells(x,y,title,author,description,link_type,link_url,image_url,original_image_url,
    expires_at,has_delete_password,plan_id,is_premium,price_yen,rental_days,viewer_id,comments_enabled)
  values(v.x,v.y,v.title,v.author,v.description,v.link_type,v.link_url,v.image_url,v.original_image_url,
    (clock_timestamp()+interval '24 hours'*v.rental_days) at time zone 'UTC',v.has_delete_password,v.plan_id,v.is_premium,
    v.price_yen,v.rental_days,v.viewer_id,v.comments_enabled) returning * into saved;
  insert into public.cell_images(cell_id,image_url,original_image_url,sort_order)
    select saved.id,i.image_url,i.original_image_url,i.sort_order
    from jsonb_to_recordset(coalesce(p->'images','[]'::jsonb)) i(image_url text,original_image_url text,sort_order integer);
  insert into public.cell_links(cell_id,link_type,link_url,sort_order)
    select saved.id,l.link_type,l.link_url,l.sort_order
    from jsonb_to_recordset(coalesce(p->'links','[]'::jsonb)) l(link_type text,link_url text,sort_order integer);
  if p_password_hash is not null and p_salt is not null then
    insert into public.cell_delete_passwords(cell_id,password_hash,salt) values(saved.id,p_password_hash,p_salt);
  end if;
  return saved.id::text;
end $$;
revoke all on function private.save_cell_payload(jsonb,text,text) from public,anon,authenticated,service_role;

create function public.save_free_cell(p_payload jsonb,p_ip_hash text,p_password_hash text,p_salt text)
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
  saved_id:=private.save_cell_payload(p_payload,p_password_hash,p_salt);
  select * into strict saved from public.cells where id::text=saved_id;
  insert into public.free_cell_posts(viewer_id,ip_hash,cell_id,created_at)
    values(p_payload->>'viewer_id',p_ip_hash,saved.id,clock_timestamp() at time zone 'UTC');
  return jsonb_build_object('status','created','cell_id',saved_id);
end $$;

create function public.reserve_checkout_cell(p_payload jsonb,p_owner_hash text,p_ip_hash text,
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

create function public.attach_checkout_session(p_order_id text,p_session_id text,p_expires_at bigint)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  update public.pending_cell_orders set stripe_session_id=p_session_id
    where id::text=p_order_id and reservation_version=1
      and (stripe_session_id is null or stripe_session_id=p_session_id)
      and extract(epoch from checkout_expires_at)::bigint=p_expires_at;
  return found;
end $$;

create function public.finish_checkout_cell(p_order_id text,p_session_id text,p_payment_intent text,
  p_payload jsonb,p_amount integer,p_currency text,p_session_expires_at bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.pending_cell_orders%rowtype; s private.board_slots%rowtype; saved_id text;
begin
  select * into strict o from public.pending_cell_orders where id::text=p_order_id;
  if not coalesce((o.cell_payload->>'x') ~ '^(0|[1-9]|[12][0-9]|3[01])$'
      and (o.cell_payload->>'y') ~ '^(0|[1-9]|[12][0-9]|3[01])$',false) then
    select * into strict o from public.pending_cell_orders where id::text=p_order_id for update;
    if o.stripe_session_id is not null and o.stripe_session_id<>p_session_id then raise exception 'Session mismatch'; end if;
    if o.status='paid' then return jsonb_build_object('status','paid','already_processed',true); end if;
    if o.status='cell_taken_refunded' then return jsonb_build_object('status','cell_taken_refunded'); end if;
    update public.pending_cell_orders set status='refund_required',stripe_session_id=p_session_id,
      stripe_payment_intent=p_payment_intent,error_message='投稿座標を確定できないため返金処理中です' where id=o.id;
    return jsonb_build_object('status','refund_required');
  end if;
  select * into strict s from private.board_slots
    where x=(o.cell_payload->>'x')::integer and y=(o.cell_payload->>'y')::integer for update;
  select * into strict o from public.pending_cell_orders where id::text=p_order_id for update;
  if o.stripe_session_id is not null and o.stripe_session_id<>p_session_id then raise exception 'Session mismatch'; end if;
  if o.status='paid' then return jsonb_build_object('status','paid','already_processed',true); end if;
  if o.status='cell_taken_refunded' then return jsonb_build_object('status','cell_taken_refunded'); end if;
  if o.status in ('refund_required','refund_failed') then return jsonb_build_object('status','refund_required'); end if;
  -- Payload except sanitized links always comes from the persisted order.
  p_payload:=o.cell_payload || jsonb_build_object('link_url',p_payload->'link_url',
    'link_type',p_payload->'link_type','links',p_payload->'links');
  update public.pending_cell_orders set stripe_session_id=p_session_id,stripe_payment_intent=p_payment_intent
    where id=o.id;
  if p_amount is null or p_currency is null or p_amount<>(o.cell_payload->>'price_yen')::integer or p_currency<>'jpy'
    or (o.reservation_version=1 and p_session_expires_at is distinct from extract(epoch from o.checkout_expires_at)::bigint)
    or s.cell_expires_at>clock_timestamp()
    or (s.hold_until>clock_timestamp() and s.order_id is distinct from p_order_id)
    or (o.reservation_version=1 and s.order_id is distinct from p_order_id) then
    update public.pending_cell_orders set status='refund_required',error_message='セルを確定できないため返金処理中です' where id=o.id;
    return jsonb_build_object('status','refund_required');
  end if;
  -- Clear only this order's hold, inside the same transaction as the cell insert.
  update private.board_slots set order_id=null,owner_hash=null,ip_hash=null,hold_until=null
    where x=s.x and y=s.y and order_id=p_order_id;
  begin
    saved_id:=private.save_cell_payload(p_payload,o.password_hash,o.password_salt);
  exception when others then
    if SQLSTATE in ('40001','40P01') then raise; end if;
    update public.pending_cell_orders set status='refund_required',error_message='投稿を確定できないため返金処理中です' where id=o.id;
    return jsonb_build_object('status','refund_required');
  end;
  update public.pending_cell_orders set status='paid',finalized_cell_id=saved_id,error_message=null where id=o.id;
  return jsonb_build_object('status','paid','cell_id',saved_id);
end $$;

create function public.release_checkout_cell(p_order_id text,p_session_id text)
returns boolean language plpgsql security definer set search_path='' as $$
declare o public.pending_cell_orders%rowtype; s private.board_slots%rowtype;
begin
  select * into strict o from public.pending_cell_orders where id::text=p_order_id;
  select * into s from private.board_slots where order_id=p_order_id for update;
  select * into strict o from public.pending_cell_orders where id::text=p_order_id for update;
  if o.stripe_session_id is not null and o.stripe_session_id<>p_session_id then raise exception 'Session mismatch'; end if;
  if o.status in ('paid','cell_taken_refunded','refund_required','refund_failed') then return false; end if;
  update private.board_slots set order_id=null,owner_hash=null,ip_hash=null,hold_until=null where x=s.x and y=s.y and order_id=p_order_id;
  update public.pending_cell_orders set status='cancelled',stripe_session_id=p_session_id where id=o.id;
  return true;
end $$;

create function public.record_checkout_refund(p_order_id text,p_refund_id text,p_refund_status text)
returns boolean language plpgsql security definer set search_path='' as $$
declare o public.pending_cell_orders%rowtype;
begin
  select * into strict o from public.pending_cell_orders where id::text=p_order_id;
  perform 1 from private.board_slots where order_id=p_order_id for update;
  update public.pending_cell_orders set status=case when p_refund_id is null then 'refund_failed' else 'cell_taken_refunded' end,
    refund_id=p_refund_id,refund_status=p_refund_status,
    error_message=case when p_refund_id is null then '返金を再試行する必要があります' else 'セルを確定できないため返金しました' end
    where id::text=p_order_id and status in ('refund_required','refund_failed');
  if not found then return false; end if;
  update private.board_slots set order_id=null,owner_hash=null,ip_hash=null,hold_until=null where order_id=p_order_id;
  return true;
end $$;

create function public.board_availability() returns jsonb
language sql security definer set search_path='' as $$
  select jsonb_build_object('server_now',clock_timestamp(),
    'cells',coalesce((select jsonb_agg(jsonb_build_object('x',x,'y',y,'expires_at',cell_expires_at))
      from private.board_slots where cell_expires_at>statement_timestamp()),'[]'::jsonb),
    'holds',coalesce((select jsonb_agg(jsonb_build_object('x',x,'y',y,'expires_at',hold_until))
      from private.board_slots where hold_until>statement_timestamp()
        and (cell_expires_at is null or cell_expires_at<=statement_timestamp())),'[]'::jsonb));
$$;

do $$ declare sig text; begin
  foreach sig in array array[
    'save_free_cell(jsonb,text,text,text)',
    'reserve_checkout_cell(jsonb,text,text,text,text,text,text)',
    'attach_checkout_session(text,text,bigint)',
    'finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)',
    'release_checkout_cell(text,text)',
    'record_checkout_refund(text,text,text)', 'board_availability()'
  ] loop
    execute 'revoke all on function public.'||sig||' from public,anon,authenticated';
    execute 'grant execute on function public.'||sig||' to service_role';
  end loop;
end $$;
commit;
