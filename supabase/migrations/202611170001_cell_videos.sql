begin;
-- Requires reservations and editing migration. No public video paths or browser writes.
alter table public.cells add column has_video boolean not null default false;
create table private.cell_videos (
 id uuid primary key default gen_random_uuid(),
 owner_hash text not null check(owner_hash ~ '^[0-9a-f]{64}$'),
 request_key uuid not null,
 path text not null unique,
 expected_size integer not null check(expected_size between 1 and 20971520),
 duration double precision check(duration>0 and duration<=60),
 state text not null default 'uploading' check(state in ('uploading','ready','reserved','published','deleting','deleted')),
 order_id text unique,
 cell_id text unique,
 created_at timestamptz not null default clock_timestamp(),
 unique(owner_hash,request_key)
);
alter table private.cell_videos enable row level security;
revoke all on private.cell_videos from public,anon,authenticated,service_role;
create function public.create_video_upload(p_owner text,p_request uuid,p_size integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v private.cell_videos%rowtype; vid uuid:=gen_random_uuid();
begin
 if p_owner is null or p_owner !~ '^[0-9a-f]{64}$' or p_request is null or p_size is null or p_size<1 or p_size>20971520 then raise exception 'Invalid video'; end if;
 perform pg_advisory_xact_lock(hashtextextended('video-owner:'||p_owner,0));
 select * into v from private.cell_videos where owner_hash=p_owner and request_key=p_request;
 if found then
   if v.state<>'uploading' or v.expected_size<>p_size or v.created_at<clock_timestamp()-interval '10 minutes' then return null; end if;
 else
   if (select count(*) from private.cell_videos where owner_hash=p_owner and created_at>clock_timestamp()-interval '1 hour')>=10 then return null; end if;
   insert into private.cell_videos(id,owner_hash,request_key,path,expected_size)
     values(vid,p_owner,p_request,vid::text||'/video.mp4',p_size) returning * into v;
 end if;
 return jsonb_build_object('id',v.id,'path',v.path);
end $$;
create function public.inspect_video_upload(p_id uuid,p_owner text) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('id',id,'path',path,'state',state,'expected_size',expected_size)
 from private.cell_videos where id=p_id and owner_hash=p_owner and state in ('uploading','ready')
   and created_at>clock_timestamp()-interval '24 hours' and order_id is null;
$$;
create function public.complete_video_upload(p_id uuid,p_owner text,p_duration double precision) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if p_duration is null or p_duration<=0 or p_duration>60 then return false; end if;
 update private.cell_videos set state='ready',duration=p_duration where id=p_id and owner_hash=p_owner
   and state in ('uploading','ready') and order_id is null and created_at>clock_timestamp()-interval '24 hours';
 return found;
end $$;

-- The existing owner/coordinate locks and reservation transaction stay intact.
alter function public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) rename to reserve_checkout_cell_before_video;
alter function public.reserve_checkout_cell_before_video(jsonb,text,text,text,text,text,text) set schema private;
revoke all on function private.reserve_checkout_cell_before_video(jsonb,text,text,text,text,text,text) from public,anon,authenticated,service_role;
create function public.reserve_checkout_cell(p_payload jsonb,p_owner_hash text,p_ip_hash text,p_request_key text,p_origin text,p_password_hash text,p_salt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v private.cell_videos%rowtype; r jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('checkout-owner:'||p_owner_hash,0));
 -- Replay always uses the original persisted order, never another attachment.
 if exists(select 1 from public.pending_cell_orders where owner_hash=p_owner_hash and request_key=p_request_key and reservation_version=1)
   or nullif(p_payload->>'video_id','') is null then
   return private.reserve_checkout_cell_before_video(p_payload,p_owner_hash,p_ip_hash,p_request_key,p_origin,p_password_hash,p_salt);
 end if;
 if p_payload->>'plan_id' not in ('premium_1d','premium_7d','premium_30d') or not coalesce((p_payload->>'is_premium')::boolean,false) then
   return jsonb_build_object('status','video_conflict');
 end if;
 select * into v from private.cell_videos where id=(p_payload->>'video_id')::uuid for update;
 if not found or v.owner_hash is distinct from p_owner_hash or v.state<>'ready' or v.order_id is not null
   or v.created_at<=clock_timestamp()-interval '24 hours' then return jsonb_build_object('status','video_conflict'); end if;
 r:=private.reserve_checkout_cell_before_video(p_payload,p_owner_hash,p_ip_hash,p_request_key,p_origin,p_password_hash,p_salt);
 if r->>'status'='reserved' then
   update private.cell_videos set order_id=r->'order'->>'id',state='reserved' where id=v.id;
 end if;
 return r;
end $$;

alter function private.save_cell_payload(jsonb,text,text) rename to save_cell_payload_before_video;
create function private.save_cell_payload(p jsonb,p_password_hash text,p_salt text) returns text
language plpgsql security definer set search_path='' as $$
declare v private.cell_videos%rowtype; saved text;
begin
 if nullif(p->>'video_id','') is not null then
   select * into v from private.cell_videos where id=(p->>'video_id')::uuid for update;
   if not found or v.state<>'reserved' or v.cell_id is not null or not exists(
     select 1 from public.pending_cell_orders o where o.id::text=v.order_id and o.owner_hash=v.owner_hash
       and o.status='pending' and o.cell_payload->>'video_id'=v.id::text
       and o.cell_payload->>'x'=p->>'x' and o.cell_payload->>'y'=p->>'y'
       and o.cell_payload->>'plan_id'=p->>'plan_id' and p->>'plan_id' in ('premium_1d','premium_7d','premium_30d')) then
     raise exception 'Video binding mismatch';
   end if;
 end if;
 saved:=private.save_cell_payload_before_video(p,p_password_hash,p_salt);
 if v.id is not null then
   update private.cell_videos set state='published',cell_id=saved where id=v.id;
   update public.cells set has_video=true where id::text=saved;
 end if;
 return saved;
end $$;
-- Link sanitization in finish_checkout_cell may normalize payload fields. Match only
-- authoritative identity/coordinates here; the caller already reloads order payload.
create function public.play_cell_video(p_cell text) returns jsonb
language sql security definer set search_path='' as $$
 select jsonb_build_object('path',v.path,'expires_at',c.expires_at at time zone 'UTC')
 from private.cell_videos v join public.cells c on c.id::text=v.cell_id
 join public.pending_cell_orders o on o.id::text=v.order_id
 where v.cell_id=p_cell and v.state='published' and c.is_premium and c.has_video
   and (c.expires_at at time zone 'UTC')>clock_timestamp() and o.status='paid' and o.finalized_cell_id=v.cell_id;
$$;

-- Tombstones are permanent: deleted upload tokens cannot later attach elsewhere.
-- Wait beyond the two-hour signed upload token lifetime, including reissue window.
create function public.claim_video_garbage() returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 with candidates as (
   select v.id from private.cell_videos v where v.created_at<clock_timestamp()-interval '3 hours' and (
     v.state='deleting' or (v.state in ('uploading','ready') and v.created_at<clock_timestamp()-interval '24 hours')
     or (v.state='reserved' and exists(select 1 from public.pending_cell_orders o where o.id::text=v.order_id and o.status in ('cancelled','cell_taken_refunded')))
     or (v.state='published' and not exists(select 1 from public.cells c where c.id::text=v.cell_id and (c.expires_at at time zone 'UTC')>clock_timestamp()))
   ) order by v.created_at limit 50 for update skip locked
 ), claimed as (
   update private.cell_videos set state='deleting' where id in(select id from candidates) returning id,path
 ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'path',path)),'[]'::jsonb) into result from claimed;
 return result;
end $$;
create function public.ack_video_garbage(p_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update private.cell_videos set state='deleted' where id=p_id and state='deleting';return found;
end $$;

revoke all on function private.save_cell_payload(jsonb,text,text) from public,anon,authenticated,service_role;
do $$ declare sig text; begin
 foreach sig in array array['create_video_upload(text,uuid,integer)','inspect_video_upload(uuid,text)',
 'complete_video_upload(uuid,text,double precision)','reserve_checkout_cell(jsonb,text,text,text,text,text,text)',
 'play_cell_video(text)','claim_video_garbage()','ack_video_garbage(uuid)'] loop
 execute 'revoke all on function public.'||sig||' from public,anon,authenticated';
 execute 'grant execute on function public.'||sig||' to service_role';
 end loop;
end $$;

-- Dedicated PRIVATE bucket, no anon/authenticated Storage policies are added.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('cell-videos','cell-videos',false,20971520,array['video/mp4']);
-- Also constrain any pre-existing broad permissive Storage policies.
create policy cell_videos_no_browser_access on storage.objects as restrictive for all to anon,authenticated
 using(bucket_id<>'cell-videos') with check(bucket_id<>'cell-videos');
commit;
