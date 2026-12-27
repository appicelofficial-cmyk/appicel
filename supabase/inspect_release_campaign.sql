select
 (select count(*)=3 from pg_class where oid in(to_regclass('private.release_campaign'),to_regclass('private.release_campaign_history'),to_regclass('private.release_campaign_posts'))) as tables_present,
 (select bool_and(relrowsecurity) from pg_class where oid in('private.release_campaign'::regclass,'private.release_campaign_history'::regclass,'private.release_campaign_posts'::regclass)) as private_rls_enabled,
 not exists(select 1 from unnest(array['anon','authenticated','service_role']) r cross join unnest(array['private.release_campaign','private.release_campaign_history','private.release_campaign_posts']) t where has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE')) as direct_table_access_denied,
 not exists(select 1 from unnest(array['anon','authenticated']) r cross join unnest(array['public.release_campaign_state()','public.release_campaign_admin()','public.save_release_campaign(integer,boolean)','public.publish_release_cell(jsonb,text,text,text,integer,text,text)']) f where has_function_privilege(r,f,'EXECUTE')) as browser_rpc_denied,
 (select bool_and(has_function_privilege('service_role',f,'EXECUTE')) from unnest(array['public.release_campaign_state()','public.release_campaign_admin()','public.save_release_campaign(integer,boolean)','public.publish_release_cell(jsonb,text,text,text,integer,text,text)']) f) as service_rpc_allowed,
 (select bool_and(prosecdef and proconfig@>array['search_path=""']) from pg_proc where oid in('public.release_campaign_state()'::regprocedure,'public.release_campaign_admin()'::regprocedure,'public.save_release_campaign(integer,boolean)'::regprocedure,'public.publish_release_cell(jsonb,text,text,text,integer,text,text)'::regprocedure)) as rpc_definer_and_search_path,
 (select count(*)=1 from private.release_campaign where id=1) as singleton_present,
 (select enabled from private.release_campaign where id=1) as campaign_enabled,
 (select version from private.release_campaign where id=1) as current_version;
