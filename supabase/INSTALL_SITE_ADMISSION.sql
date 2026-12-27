begin;
set local lock_timeout='5s';
create schema if not exists private;
create table if not exists private.site_admission_control (
 id integer primary key check(id=1),paused boolean not null default false,
 version integer not null default 0 check(version>=0),updated_at timestamptz not null default clock_timestamp()
);
insert into private.site_admission_control(id) values(1) on conflict(id) do nothing;
alter table private.site_admission_control enable row level security;
revoke all on private.site_admission_control from public,anon,authenticated,service_role;
create table if not exists private.site_admission_history (
 version integer primary key check(version>0),paused boolean not null,changed_at timestamptz not null
);
alter table private.site_admission_history enable row level security;
revoke all on private.site_admission_history from public,anon,authenticated,service_role;

create or replace function public.site_admission_paused() returns boolean language plpgsql stable security definer set search_path='' as $$
declare result boolean;
begin
 select paused into result from private.site_admission_control where id=1;
 if not found then raise exception 'Admission state unavailable';end if;
 return result;
end $$;
create or replace function public.site_admission_admin() returns jsonb language sql volatile security definer set search_path='' as $$
 select pg_catalog.jsonb_build_object('paused',a.paused,'version',a.version,'updated_at',a.updated_at,
 'history',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('paused',h.paused,'version',h.version,'changed_at',h.changed_at) order by h.version desc)
 from (select * from private.site_admission_history order by version desc limit 10) h),'[]'::jsonb))
 from private.site_admission_control a where id=1;
$$;
create or replace function public.save_site_admission(p_expected_version integer,p_paused boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare current_row private.site_admission_control%rowtype;
begin
 if p_expected_version is null or p_expected_version<0 or p_paused is null then raise exception 'Invalid admission state';end if;
 select * into current_row from private.site_admission_control where id=1 for update;
 if not found then raise exception 'Admission state unavailable';end if;
 if current_row.version<>p_expected_version then return pg_catalog.jsonb_build_object('status','conflict');end if;
 if current_row.paused=p_paused then return pg_catalog.jsonb_build_object('status','saved','state',public.site_admission_admin());end if;
 update private.site_admission_control set paused=p_paused,version=version+1,updated_at=pg_catalog.clock_timestamp() where id=1 returning * into current_row;
 insert into private.site_admission_history(version,paused,changed_at) values(current_row.version,current_row.paused,current_row.updated_at);
 return pg_catalog.jsonb_build_object('status','saved','state',public.site_admission_admin());
end $$;
revoke all on function public.site_admission_paused() from public,anon,authenticated;
revoke all on function public.site_admission_admin() from public,anon,authenticated;
revoke all on function public.save_site_admission(integer,boolean) from public,anon,authenticated;
grant execute on function public.site_admission_paused() to service_role;
grant execute on function public.site_admission_admin() to service_role;
grant execute on function public.save_site_admission(integer,boolean) to service_role;
notify pgrst,'reload schema';
commit;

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
