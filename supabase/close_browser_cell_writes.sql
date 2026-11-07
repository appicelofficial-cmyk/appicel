-- Standalone proposal. Not part of the reservation migration; no row changes.
-- Review CELLS_WRITE_LOCKDOWN.md for the legacy browser cleanup loop first.
begin;
set local lock_timeout = '5s';

revoke all privileges on table public.cells from public, anon, authenticated;
-- Table-level REVOKE does not remove existing column grants.
do $$ declare cols text; begin
  select string_agg(quote_ident(attname), ',') into cols
    from pg_catalog.pg_attribute
    where attrelid = 'public.cells'::regclass and attnum > 0 and not attisdropped;
  execute format(
    'revoke insert (%s), update (%s), references (%s) on public.cells from public, anon, authenticated',
    cols, cols, cols);
end $$;

grant select on table public.cells to anon, authenticated;
-- Existing server routes use this role, not a browser role.
grant select, insert, update, delete on table public.cells to service_role;

alter table public.cells enable row level security;
drop policy if exists "Allow expired cell delete" on public.cells;
drop policy if exists cells_public_read on public.cells;
create policy cells_public_read on public.cells
  for select to anon, authenticated using (true);

-- Fail closed if role inheritance or a changed service role defeats the plan.
do $$ declare browser_role text; privilege_name text; begin
  foreach browser_role in array array['anon','authenticated'] loop
    if not has_table_privilege(browser_role, 'public.cells', 'SELECT') then
      raise exception 'Browser SELECT privilege missing';
    end if;
    foreach privilege_name in array array['INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] loop
      if has_table_privilege(browser_role, 'public.cells', privilege_name) then
        raise exception 'Unexpected effective browser table privilege: % %', browser_role, privilege_name;
      end if;
    end loop;
    if has_any_column_privilege(browser_role, 'public.cells', 'INSERT,UPDATE,REFERENCES') then
      raise exception 'Unexpected effective browser column write privilege';
    end if;
    if exists (select 1 from pg_roles r join pg_class c on c.oid='public.cells'::regclass
      where r.rolname=browser_role and (r.rolsuper or r.rolbypassrls or r.oid=c.relowner)) then
      raise exception 'Unexpected browser RLS bypass or table ownership';
    end if;
    if current_setting('server_version_num')::integer >= 170000 then
      if has_table_privilege(browser_role, 'public.cells', 'MAINTAIN') then
        raise exception 'Unexpected effective browser MAINTAIN privilege';
      end if;
    end if;
  end loop;
  if not exists (select 1 from pg_roles where rolname='service_role' and rolbypassrls) then
    raise exception 'Expected service_role BYPASSRLS; review before applying';
  end if;
end $$;
commit;
