-- READ ONLY. Run only AFTER the reservation migration has committed.
begin transaction isolation level repeatable read read only;
set local statement_timeout = '15s';

select transaction_timestamp() as checked_at,
  (select count(*)=1024 from private.board_slots) as all_coordinates_exist,
  (select relrowsecurity from pg_class where oid='private.board_slots'::regclass) as slots_rls,
  (select relrowsecurity from pg_class where oid='public.pending_cell_orders'::regclass) as orders_rls,
  exists(select 1 from pg_trigger where tgrelid='public.cells'::regclass
    and tgname='cells_coordinate_guard' and tgenabled in ('O','A')) as coordinate_trigger_enabled,
  not exists(select 1 from public.cells c
    left join private.board_slots s on s.x=c.x and s.y=c.y
    where (c.expires_at at time zone 'UTC')>transaction_timestamp()
      and (s.cell_id is distinct from c.id::text
        or s.cell_expires_at is distinct from (c.expires_at at time zone 'UTC'))) as active_cells_match_ledger;

select r as role_name,
  not has_table_privilege(r,'private.board_slots','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as slots_denied,
  not has_any_column_privilege(r,'private.board_slots','SELECT,INSERT,UPDATE,REFERENCES') as slot_columns_denied,
  not has_table_privilege(r,'public.pending_cell_orders','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as orders_denied,
  not has_any_column_privilege(r,'public.pending_cell_orders','SELECT,INSERT,UPDATE,REFERENCES') as order_columns_denied
from unnest(array['anon','authenticated']) t(r);

select signature,
  not has_function_privilege('anon',signature,'EXECUTE')
    and not has_function_privilege('authenticated',signature,'EXECUTE')
    and has_function_privilege('service_role',signature,'EXECUTE') as service_only,
  p.prosecdef as security_definer,
  pg_get_userbyid(p.proowner) as owner, p.proconfig
from unnest(array[
 'public.save_free_cell(jsonb,text,text,text)',
 'public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)',
 'public.attach_checkout_session(text,text,bigint)',
 'public.finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)',
 'public.release_checkout_cell(text,text)',
 'public.record_checkout_refund(text,text,text)',
 'public.board_availability()'
]) t(signature) join pg_proc p on p.oid=to_regprocedure(signature);
-- Exactly seven rows; all service_only/security_definer true, administrative owner,
-- and empty search_path. Also run inspect_cells_write_lockdown.sql separately.
commit;
