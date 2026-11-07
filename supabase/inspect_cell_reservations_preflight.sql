-- READ ONLY; run before applying the reservation migration, not automatically.
begin transaction isolation level repeatable read read only;
set local statement_timeout = '15s';

select transaction_timestamp() as checked_at,
  (select count(*) from (
    select x,y from public.cells
    where (expires_at at time zone 'UTC')>transaction_timestamp()
    group by x,y having count(*)>1
  ) d) as active_duplicate_coordinates,
  (select count(*) from public.cells
    where (expires_at at time zone 'UTC')>transaction_timestamp()
      and (x is null or y is null or x<0 or x>31 or y<0 or y>31)) as active_invalid_coordinates,
  to_regclass('private.board_slots') is null as reservation_table_absent,
  not exists(select 1 from pg_attribute
    where attrelid='public.pending_cell_orders'::regclass
      and attname='reservation_version' and not attisdropped) as reservation_column_absent;

select c.relname as table_name,a.attname as column_name,
       format_type(a.atttypid,a.atttypmod) as column_type
from pg_attribute a join pg_class c on c.oid=a.attrelid
where a.attrelid in ('public.cells'::regclass,'public.free_cell_posts'::regclass)
  and a.attname in ('id','expires_at','created_at') and not a.attisdropped
order by c.relname,a.attname;

-- These prerequisite functions must already exist; do not reapply their migrations.
select signature, to_regprocedure(signature) is not null as present
from unnest(array[
 'public.consume_posting_attempt(text,text)',
 'public.save_free_cell(jsonb,text,text,text)',
 'public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)',
 'public.attach_checkout_session(text,text,bigint)',
 'public.finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)',
 'public.release_checkout_cell(text,text)',
 'public.record_checkout_refund(text,text,text)',
 'public.board_availability()'
]) t(signature);
-- Before first migration: limiter present, seven reservation RPCs absent.
-- Inspect the limiter's actual signature against 202610300001 if absent.
commit;
