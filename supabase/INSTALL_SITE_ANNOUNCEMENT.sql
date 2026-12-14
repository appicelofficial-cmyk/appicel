-- Apply first to appicel-test (axvkqoehexqjfwapnfwt).
-- Run this entire file once. Final SELECT verifies privileges and initial state.
begin;
create schema if not exists private;
create table private.site_announcement (
 id smallint primary key check (id=1), message text not null default '' check (octet_length(message)<=4000 and char_length(message)<=3000),
 enabled boolean not null default false, version integer not null default 0 check (version>=0), updated_at timestamptz not null default clock_timestamp(),
 check (not enabled or length(btrim(message))>0)
);
insert into private.site_announcement(id) values(1);
alter table private.site_announcement enable row level security;
revoke all on private.site_announcement from public,anon,authenticated,service_role;
create table private.site_announcement_history (
 version integer primary key check(version>0),message text not null check(octet_length(message)<=4000 and char_length(message)<=3000),
 enabled boolean not null, saved_at timestamptz not null default clock_timestamp()
);
alter table private.site_announcement_history enable row level security;
revoke all on private.site_announcement_history from public,anon,authenticated,service_role;

create function public.site_announcement_public() returns jsonb language sql stable security definer set search_path='' as $$
 select pg_catalog.jsonb_build_object('message',case when enabled then message else '' end) from private.site_announcement where id=1;
$$;
create function public.site_announcement_admin() returns jsonb language sql volatile security definer set search_path='' as $$
 select pg_catalog.jsonb_build_object('message',a.message,'enabled',a.enabled,'version',a.version,'updated_at',a.updated_at,
 'history',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('message',h.message,'enabled',h.enabled,'version',h.version,'saved_at',h.saved_at) order by h.version desc)
 from (select * from private.site_announcement_history order by version desc limit 10) h),'[]'::jsonb))
 from private.site_announcement a where id=1;
$$;
create function public.save_site_announcement(p_expected_version integer,p_message text,p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare current_row private.site_announcement%rowtype;
begin
 if p_expected_version is null or p_expected_version<0 or p_message is null or p_enabled is null
 or pg_catalog.octet_length(p_message)>4000 or pg_catalog.char_length(p_message)>3000
 or (p_enabled and pg_catalog.length(pg_catalog.btrim(p_message))=0) then raise exception 'Invalid announcement';end if;
 select * into current_row from private.site_announcement where id=1 for update;
 if not found then raise exception 'Announcement unavailable';end if;
 if current_row.version<>p_expected_version then return pg_catalog.jsonb_build_object('status','conflict');end if;
 if current_row.message=p_message and current_row.enabled=p_enabled then
  return pg_catalog.jsonb_build_object('status','saved','state',public.site_announcement_admin());
 end if;
 update private.site_announcement set message=p_message,enabled=p_enabled,version=version+1,updated_at=pg_catalog.clock_timestamp() where id=1 returning * into current_row;
 insert into private.site_announcement_history(version,message,enabled,saved_at) values(current_row.version,current_row.message,current_row.enabled,current_row.updated_at);
 return pg_catalog.jsonb_build_object('status','saved','state',public.site_announcement_admin());
end;
$$;
revoke all on function public.site_announcement_public() from public,anon,authenticated;
revoke all on function public.site_announcement_admin() from public,anon,authenticated;
revoke all on function public.save_site_announcement(integer,text,boolean) from public,anon,authenticated;
grant execute on function public.site_announcement_public() to service_role;
grant execute on function public.site_announcement_admin() to service_role;
grant execute on function public.save_site_announcement(integer,text,boolean) to service_role;
notify pgrst, 'reload schema';
commit;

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
