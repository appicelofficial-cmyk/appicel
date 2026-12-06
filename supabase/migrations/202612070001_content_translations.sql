begin;
create table private.content_translation_budget (
 singleton boolean primary key default true check(singleton), characters bigint not null default 0 check(characters>=0)
);
insert into private.content_translation_budget values(true,0);
create table private.content_translations (
 key text primary key check(key ~ '^[0-9a-f]{64}$'), token uuid not null,
 lease_until timestamptz not null, translated_text text, characters integer not null check(characters between 1 and 2000)
);
alter table private.content_translation_budget enable row level security;
alter table private.content_translations enable row level security;
revoke all on private.content_translation_budget,private.content_translations from public,anon,authenticated,service_role;

-- A lifetime ceiling, shared across all server instances. Failed/abandoned calls are
-- conservatively counted and never refunded, so retries cannot exceed the ceiling.
create function public.claim_content_translations(p_items jsonb,p_limit bigint) returns jsonb
language plpgsql security definer set search_path='' as $$
declare item jsonb; cached private.content_translations%rowtype; used bigint; job uuid; result jsonb:='[]'; size integer;
begin
 if p_limit is null or p_limit<1 or p_limit>1000000 or jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>40 then raise exception 'Invalid translation request'; end if;
 select characters into used from private.content_translation_budget where singleton for update;
 for item in select value from jsonb_array_elements(p_items) loop
  size:=(item->>'characters')::integer;
  if item->>'key' is null or item->>'key' !~ '^[0-9a-f]{64}$' or size is null or size<1 or size>2000 then raise exception 'Invalid translation item'; end if;
  select * into cached from private.content_translations where key=item->>'key';
  if found and cached.translated_text is not null then
   result:=result||jsonb_build_array(jsonb_build_object('key',cached.key,'status','cached','text',cached.translated_text));
  elsif found and cached.lease_until>clock_timestamp() then
   result:=result||jsonb_build_array(jsonb_build_object('key',cached.key,'status','busy'));
  elsif used+size>p_limit then
   result:=result||jsonb_build_array(jsonb_build_object('key',item->>'key','status','quota'));
  else
   job:=gen_random_uuid();used:=used+size;
   insert into private.content_translations(key,token,lease_until,characters) values(item->>'key',job,clock_timestamp()+interval '2 minutes',size)
    on conflict(key) do update set token=excluded.token,lease_until=excluded.lease_until,characters=excluded.characters;
   result:=result||jsonb_build_array(jsonb_build_object('key',item->>'key','status','claimed','token',job));
  end if;
 end loop;
 update private.content_translation_budget set characters=used where singleton;
 return result;
end $$;
create function public.store_content_translations(p_items jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare item jsonb;
begin
 if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)>40 then raise exception 'Invalid translation result'; end if;
 for item in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(item->'text') is distinct from 'string' or length(item->>'text')>20000 then raise exception 'Invalid translated text'; end if;
  update private.content_translations set translated_text=item->>'text'
   where key=item->>'key' and token=(item->>'token')::uuid and translated_text is null and lease_until>clock_timestamp();
  if not found then raise exception 'Translation lease changed'; end if;
 end loop;
 return true;
end $$;
revoke all on function public.claim_content_translations(jsonb,bigint),public.store_content_translations(jsonb) from public,anon,authenticated;
grant execute on function public.claim_content_translations(jsonb,bigint),public.store_content_translations(jsonb) to service_role;
notify pgrst,'reload schema';
commit;
