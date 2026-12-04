begin;
-- MP4-only readiness; no conversion queue, FFmpeg worker or conversion RPCs.
alter table private.cell_videos add column thumbnail_ready boolean not null default false;

create function public.mark_video_thumbnail(p_id uuid,p_owner text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 update private.cell_videos set thumbnail_ready=true
 where id=p_id and owner_hash=p_owner and state in ('uploading','ready') and order_id is null
   and created_at>clock_timestamp()-interval '24 hours';
 return found;
end $$;

create or replace function public.complete_video_upload(p_id uuid,p_owner text,p_duration double precision) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if p_duration is null or p_duration<=0 or p_duration>60 then return false; end if;
 update private.cell_videos set state='ready',duration=p_duration
 where id=p_id and owner_hash=p_owner and state in ('uploading','ready') and order_id is null
   and expected_size<=20000000 and thumbnail_ready and created_at>clock_timestamp()-interval '24 hours';
 return found;
end $$;

create or replace function public.reserve_checkout_cell(p_payload jsonb,p_owner_hash text,p_ip_hash text,p_request_key text,p_origin text,p_password_hash text,p_salt text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v private.cell_videos%rowtype; r jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('checkout-owner:'||p_owner_hash,0));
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
 if not v.thumbnail_ready or v.expected_size>20000000 then return jsonb_build_object('status','video_preparing'); end if;
 r:=private.reserve_checkout_cell_before_video(p_payload,p_owner_hash,p_ip_hash,p_request_key,p_origin,p_password_hash,p_salt);
 if r->>'status'='reserved' then
   update private.cell_videos set order_id=r->'order'->>'id',state='reserved' where id=v.id;
 end if;
 return r;
end $$;

revoke all on function public.mark_video_thumbnail(uuid,text),public.complete_video_upload(uuid,text,double precision),
 public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.mark_video_thumbnail(uuid,text),public.complete_video_upload(uuid,text,double precision),
 public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
