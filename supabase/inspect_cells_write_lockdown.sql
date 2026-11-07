-- Read-only: one row / one JSON, no application values or function bodies.
begin transaction isolation level repeatable read read only;
set local statement_timeout = '15s';
with browser_checks as (
  select r.role_name,
    has_table_privilege(r.role_name,'public.cells','SELECT') as can_select,
    not has_table_privilege(r.role_name,'public.cells',
      'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') as table_writes_denied,
    case when current_setting('server_version_num')::integer >= 170000
      then not has_table_privilege(r.role_name,'public.cells','MAINTAIN')
      else true end as maintain_denied_or_unsupported,
    not has_any_column_privilege(r.role_name,'public.cells',
      'INSERT,UPDATE,REFERENCES') as column_writes_denied,
    not p.rolsuper and not p.rolbypassrls as no_rls_bypass,
    c.relowner <> p.oid as not_table_owner
  from (values ('anon'),('authenticated')) r(role_name)
  join pg_roles p on p.rolname=r.role_name
  cross join pg_class c where c.oid='public.cells'::regclass
), public_write_grants as (
  select a.privilege_type from pg_class c
  cross join lateral aclexplode(c.relacl) a
  where c.oid='public.cells'::regclass and a.grantee=0 and a.privilege_type<>'SELECT'
  union all
  select a.privilege_type from pg_attribute c
  cross join lateral aclexplode(c.attacl) a
  where c.attrelid='public.cells'::regclass and a.grantee=0 and a.privilege_type<>'SELECT'
)
select jsonb_build_object(
  'rls_enabled',(select relrowsecurity from pg_class where oid='public.cells'::regclass),
  'browser_checks',(select jsonb_agg(to_jsonb(b)) from browser_checks b),
  'public_write_grants_absent',not exists(select 1 from public_write_grants),
  'service_role',jsonb_build_object(
    'select',has_table_privilege('service_role','public.cells','SELECT'),
    'insert',has_table_privilege('service_role','public.cells','INSERT'),
    'update',has_table_privilege('service_role','public.cells','UPDATE'),
    'delete',has_table_privilege('service_role','public.cells','DELETE'),
    'bypass_rls',(select rolbypassrls from pg_roles where rolname='service_role')),
  'policies',(select coalesce(jsonb_agg(jsonb_build_object(
    'name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,
    'roles',(select jsonb_agg(case when r=0 then 'PUBLIC' else pg_get_userbyid(r) end)
      from unnest(p.polroles) r),
    'using_true',coalesce(pg_get_expr(p.polqual,p.polrelid)='true',false)
  )),'[]'::jsonb) from pg_policy p where p.polrelid='public.cells'::regclass),
  'note','Expect only cells_public_read SELECT policy; inspect extra/restrictive policies separately. Function/RPC write paths require separate review.'
) as cells_write_lockdown_report;
commit;
