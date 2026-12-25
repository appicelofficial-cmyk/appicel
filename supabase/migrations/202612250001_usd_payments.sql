begin;
set local lock_timeout='5s';
create table private.usd_payment_migration_backup(signature text primary key,definition text not null);
alter table private.usd_payment_migration_backup enable row level security;
revoke all on private.usd_payment_migration_backup from public,anon,authenticated,service_role;
insert into private.usd_payment_migration_backup select s,pg_get_functiondef(s::regprocedure) from unnest(array[
 'public.finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)',
 'private.support_capture_snapshot(jsonb,text)',
 'public.support_incident_targets(uuid,text,integer,text,timestamp with time zone)',
 'public.save_free_cell(jsonb,text,text,text,text)'
]) s;
alter table public.cells add column currency text not null default 'jpy' check(currency in ('jpy','usd')),
 add column amount_minor integer check(amount_minor>=0);
update public.cells set amount_minor=price_yen;
grant select(currency,amount_minor) on public.cells to anon,authenticated;
alter table private.support_orders add column currency text not null default 'jpy' check(currency in ('jpy','usd')),
 add column amount_minor integer check(amount_minor>=0);
update private.support_orders set amount_minor=amount_yen;

create function private.usd_sale_payload_valid(p jsonb) returns boolean language sql immutable set search_path='' as $$
 select coalesce(p->>'currency'='usd' and (p->>'amount_minor')::integer=v.amount and (p->>'rental_days')::integer=v.days
 and (p->>'is_premium')::boolean=v.premium and jsonb_typeof(p->'payment_livemode')='boolean',false)
 from (values('normal_1d',100,1,false),('normal_7d',600,7,false),('premium_1d',300,1,true),('premium_7d',1800,7,true)) v(plan,amount,days,premium)
 where v.plan=p->>'plan_id';
$$;
revoke all on function private.usd_sale_payload_valid(jsonb) from public,anon,authenticated,service_role;
alter function public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) rename to reserve_checkout_cell_before_currency;
alter function public.reserve_checkout_cell_before_currency(jsonb,text,text,text,text,text,text) set schema private;
revoke all on function private.reserve_checkout_cell_before_currency(jsonb,text,text,text,text,text,text) from public,anon,authenticated,service_role;
create function public.reserve_checkout_cell(p_payload jsonb,p_owner_hash text,p_ip_hash text,p_request_key text,p_origin text,p_password_hash text,p_salt text)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.pending_cell_orders where owner_hash=p_owner_hash and request_key=p_request_key and reservation_version=1)
 and not coalesce(private.usd_sale_payload_valid(p_payload),false) then raise exception 'Invalid sale plan';end if;
 return private.reserve_checkout_cell_before_currency(p_payload,p_owner_hash,p_ip_hash,p_request_key,p_origin,p_password_hash,p_salt);
end $$;
revoke all on function public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) to service_role;

alter function private.save_cell_payload(jsonb,text,text) rename to save_cell_payload_before_currency;
create function private.save_cell_payload(p jsonb,p_password_hash text,p_salt text) returns text language plpgsql security definer set search_path='' as $$
declare saved text;begin
 saved:=private.save_cell_payload_before_currency(p,p_password_hash,p_salt);
 update public.cells set currency=coalesce(p->>'currency','jpy'),amount_minor=coalesce((p->>'amount_minor')::integer,(p->>'price_yen')::integer) where id::text=saved;
 return saved;
end $$;
revoke all on function private.save_cell_payload(jsonb,text,text) from public,anon,authenticated,service_role;

do $migration$ declare def text; old_check text:=$old$p_amount<>(o.cell_payload->>'price_yen')::integer or p_currency<>'jpy'$old$;
begin
 def:=pg_get_functiondef('public.finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)'::regprocedure);
 if position(old_check in def)=0 then raise exception 'Review existing fulfillment before migration';end if;
 def:=replace(def,old_check,$new$p_amount is distinct from coalesce((o.cell_payload->>'amount_minor')::integer,(o.cell_payload->>'price_yen')::integer) or p_currency is distinct from coalesce(o.cell_payload->>'currency','jpy')$new$);
 execute def;
end $migration$;

alter function private.support_capture_snapshot(jsonb,text) rename to support_capture_snapshot_before_currency;
create function private.support_capture_snapshot(o jsonb,p_source text) returns void language plpgsql security definer set search_path='' as $$
declare p jsonb:=coalesce(o->'cell_payload','{}');c text:=coalesce(p->>'currency','jpy');a integer;
begin
 perform private.support_capture_snapshot_before_currency(o,p_source);
 a:=coalesce((p->>'amount_minor')::integer,(p->>'price_yen')::integer);
 update private.support_orders set currency=c,amount_minor=a,amount_yen=case when c='jpy' then a else null end where order_id=o->>'id';
end $$;
revoke all on function private.support_capture_snapshot(jsonb,text) from public,anon,authenticated,service_role;
do $migration$ declare def text;begin
 def:=pg_get_functiondef('public.support_incident_targets(uuid,text,integer,text,timestamptz)'::regprocedure);
 if position('h.amount_yen,h.stripe_session_id' in def)=0 then raise exception 'Review existing support targets before migration';end if;
 execute replace(def,'h.amount_yen,h.stripe_session_id','h.amount_yen,h.amount_minor,h.currency,h.stripe_session_id');
end $migration$;
-- Retire direct free publication while retaining historical records and RPC signature.
create or replace function public.save_free_cell(p_payload jsonb,p_ip_hash text,p_password_hash text,p_salt text,p_edit_owner text)
returns jsonb language plpgsql security definer set search_path='' as $$begin raise exception 'Free sale plan retired';end $$;
revoke all on function public.save_free_cell(jsonb,text,text,text,text) from public,anon,authenticated;
grant execute on function public.save_free_cell(jsonb,text,text,text,text) to service_role;
notify pgrst,'reload schema';
commit;
