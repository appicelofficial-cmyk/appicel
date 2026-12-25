-- READ ONLY. Run on production before scheduling maintenance / applying migration.
select current_database() as database_name,version() as server_version,
 (select count(*) from public.cells) as existing_cells,
 (select count(*) from public.pending_cell_orders where status not in ('paid','cell_taken_refunded','cancelled') and hold_until>clock_timestamp()) as active_pending_orders,
 position('p_amount<>(o.cell_payload->>''price_yen'')::integer or p_currency<>''jpy''' in pg_get_functiondef('public.finish_checkout_cell(text,text,text,jsonb,integer,text,bigint)'::regprocedure))>0 as legacy_fulfillment_matches,
 position('h.amount_yen,h.stripe_session_id' in pg_get_functiondef('public.support_incident_targets(uuid,text,integer,text,timestamp with time zone)'::regprocedure))>0 as support_targets_match,
 to_regprocedure('private.usd_sale_payload_valid(jsonb)') is not null as already_migrated;
