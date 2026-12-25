-- ONLY before any USD order exists, while orders maintenance is verified.
-- If a USD order exists, stop and fix forward; do not restore yen-only fulfillment.
begin;
set local lock_timeout='5s';
do $$begin
 if exists(select 1 from public.pending_cell_orders where cell_payload->>'currency'='usd')
 or exists(select 1 from private.support_orders where currency='usd')
 or exists(select 1 from public.cells where currency='usd') then raise exception 'USD orders exist: rollback refused';end if;
end $$;
drop function public.reserve_checkout_cell(jsonb,text,text,text,text,text,text);
alter function private.reserve_checkout_cell_before_currency(jsonb,text,text,text,text,text,text) set schema public;
alter function public.reserve_checkout_cell_before_currency(jsonb,text,text,text,text,text,text) rename to reserve_checkout_cell;
grant execute on function public.reserve_checkout_cell(jsonb,text,text,text,text,text,text) to service_role;
drop function private.save_cell_payload(jsonb,text,text);
alter function private.save_cell_payload_before_currency(jsonb,text,text) rename to save_cell_payload;
drop function private.support_capture_snapshot(jsonb,text);
alter function private.support_capture_snapshot_before_currency(jsonb,text) rename to support_capture_snapshot;
do $$declare r record;begin
 for r in select definition from private.usd_payment_migration_backup loop execute r.definition;end loop;
end $$;
notify pgrst,'reload schema';
commit;
