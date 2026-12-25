-- Read-only postflight. All boolean fields must be true.
select
 to_regprocedure('private.usd_sale_payload_valid(jsonb)') is not null as usd_validation_present,
 to_regprocedure('private.reserve_checkout_cell_before_currency(jsonb,text,text,text,text,text,text)') is not null as reservation_backup_present,
 (select count(*)=4 from private.usd_payment_migration_backup) as function_backups_present,
 private.usd_sale_payload_valid('{"plan_id":"normal_1d","currency":"usd","amount_minor":100,"rental_days":1,"is_premium":false,"payment_livemode":true}') as normal_1d_valid,
 private.usd_sale_payload_valid('{"plan_id":"normal_7d","currency":"usd","amount_minor":600,"rental_days":7,"is_premium":false,"payment_livemode":true}') as normal_7d_valid,
 private.usd_sale_payload_valid('{"plan_id":"premium_1d","currency":"usd","amount_minor":300,"rental_days":1,"is_premium":true,"payment_livemode":true}') as premium_1d_valid,
 private.usd_sale_payload_valid('{"plan_id":"premium_7d","currency":"usd","amount_minor":1800,"rental_days":7,"is_premium":true,"payment_livemode":true}') as premium_7d_valid,
 not coalesce(private.usd_sale_payload_valid('{"plan_id":"normal_free_1d"}'),false) as free_retired,
 not has_function_privilege('anon','public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)','EXECUTE') and not has_function_privilege('authenticated','public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)','EXECUTE') as browser_reservation_denied,
 has_function_privilege('service_role','public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)','EXECUTE') as service_reservation_allowed,
 (select relrowsecurity from pg_class where oid='private.usd_payment_migration_backup'::regclass) as backup_rls_enabled;
