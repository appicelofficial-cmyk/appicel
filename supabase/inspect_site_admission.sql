select
 to_regclass('private.site_admission_control') is not null and to_regclass('private.site_admission_history') is not null as tables_present,
 (select count(*)=2 and bool_and(relrowsecurity) from pg_class where oid in ('private.site_admission_control'::regclass,'private.site_admission_history'::regclass)) as private_rls_enabled,
 not exists(select 1 from unnest(array['anon','authenticated','service_role']) role_name cross join unnest(array['private.site_admission_control','private.site_admission_history']) table_name where has_table_privilege(role_name,table_name,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')) as direct_table_access_denied,
 not exists(select 1 from unnest(array['anon','authenticated']) role_name cross join unnest(array['public.site_admission_paused()','public.site_admission_admin()','public.save_site_admission(integer,boolean)']) fn where has_function_privilege(role_name,fn,'EXECUTE')) as browser_rpc_denied,
 not exists(select 1 from unnest(array['public.site_admission_paused()','public.site_admission_admin()','public.save_site_admission(integer,boolean)']) fn where not has_function_privilege('service_role',fn,'EXECUTE')) as service_rpc_allowed,
 (select count(*)=3 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p where p.oid in ('public.site_admission_paused()'::regprocedure,'public.site_admission_admin()'::regprocedure,'public.save_site_admission(integer,boolean)'::regprocedure)) as rpc_definer_and_search_path,
 (select count(*)=1 from private.site_admission_control where id=1) as singleton_present,
 public.site_admission_paused() as currently_paused,
 (public.site_admission_admin()->>'version')::integer as current_version;
