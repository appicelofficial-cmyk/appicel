-- Read-only. Protection fields should be true. mfa_enabled and pv_rows report existing state.
select
  to_regprocedure('public.consume_user_delete_attempt(text,uuid)') is not null as deletion_limit_present,
  to_regprocedure('public.record_cell_view(text,text,text)') is not null as pv_rpc_present,
  to_regprocedure('public.support_session_active(text)') is not null as session_check_present,
  to_regprocedure('public.support_session_revoke(text)') is not null as logout_revoke_present,
  not exists (
    select 1 from (values('consume_user_delete_attempt(text,uuid)'),('record_cell_view(text,text,text)'),
      ('support_session_active(text)'),('support_session_revoke(text)')) f(signature)
    cross join (values('anon'),('authenticated')) r(role_name)
    where coalesce(has_function_privilege(role_name,to_regprocedure('public.'||signature),'EXECUTE'),true)
  ) as rpc_browser_denied,
  not exists (
    select 1 from (values('consume_user_delete_attempt(text,uuid)'),('record_cell_view(text,text,text)'),
      ('support_session_active(text)'),('support_session_revoke(text)')) f(signature)
    where not coalesce(has_function_privilege('service_role',to_regprocedure('public.'||signature),'EXECUTE'),false)
  ) as rpc_service_allowed,
  not exists (
    select 1 from (values('cells'),('cell_views'),('cell_images'),('cell_links'),('comments'),
      ('cell_delete_passwords'),('free_cell_posts'),('image_upload_logs'),('pending_cell_orders')) t(table_name)
    cross join (values('anon'),('authenticated')) r(role_name)
    where to_regclass('public.'||table_name) is not null and
      has_table_privilege(role_name,to_regclass('public.'||table_name),'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')
  ) as public_table_writes_denied,
  not exists (
    select 1 from (values('cells'),('cell_views'),('cell_images'),('cell_links'),('comments')) t(table_name)
    cross join (values('anon'),('authenticated')) r(role_name)
    where not coalesce(has_table_privilege(role_name,to_regclass('public.'||table_name),'SELECT'),false)
  ) as public_reads_preserved,
  not exists (
    select 1 from (values('cell_delete_passwords'),('free_cell_posts'),('image_upload_logs'),('pending_cell_orders')) t(table_name)
    cross join (values('anon'),('authenticated')) r(role_name)
    where to_regclass('public.'||table_name) is not null and has_table_privilege(role_name,to_regclass('public.'||table_name),'SELECT')
  ) as private_reads_denied,
  (select count(*)=4 and bool_and(c.relrowsecurity)
    from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='private'
      and c.relname in ('user_delete_attempts','cell_view_limits','support_revoked_sessions','support_mfa_state')) as private_rls_enabled,
  (select active_secret is not null from private.support_mfa_state where singleton) as mfa_enabled,
  (select count(*) from public.cell_views) as pv_rows;
