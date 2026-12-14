-- Read-only verification. Returns no announcement text or credentials.
select
 to_regclass('private.site_announcement') is not null and to_regclass('private.site_announcement_history') is not null as tables_present,
 (select count(*)=2 and bool_and(relrowsecurity) from pg_class where oid in (to_regclass('private.site_announcement'),to_regclass('private.site_announcement_history'))) as private_rls_enabled,
 not exists(select 1 from pg_class c cross join unnest(array['anon','authenticated','service_role']) r(role_name) cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) p(privilege_name)
 where c.oid in (to_regclass('private.site_announcement'),to_regclass('private.site_announcement_history')) and has_table_privilege(r.role_name,c.oid,p.privilege_name)) as direct_table_access_denied,
 (select bool_and(to_regprocedure(f.name) is not null) from unnest(array['public.site_announcement_public()','public.site_announcement_admin()','public.save_site_announcement(integer,text,boolean)']) f(name)) as rpcs_present,
 (select bool_and(not coalesce(has_function_privilege(r.role_name,to_regprocedure(f.name),'EXECUTE'),true)) from unnest(array['public.site_announcement_public()','public.site_announcement_admin()','public.save_site_announcement(integer,text,boolean)']) f(name) cross join unnest(array['anon','authenticated']) r(role_name)) as browser_rpc_denied,
 (select bool_and(coalesce(has_function_privilege('service_role',to_regprocedure(f.name),'EXECUTE'),false)) from unnest(array['public.site_announcement_public()','public.site_announcement_admin()','public.save_site_announcement(integer,text,boolean)']) f(name)) as service_rpc_allowed,
 (select (public.site_announcement_public()->>'message')=case when enabled then message else '' end from private.site_announcement where id=1) as public_visibility_matches,
 (select version from private.site_announcement where id=1) as current_version,
 (select enabled from private.site_announcement where id=1) as currently_enabled;
