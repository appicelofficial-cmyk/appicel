begin;
-- Requires support monitoring. No payment, posting, or monitoring changes.
do $$ begin if to_regprocedure('public.consume_support_login_attempt(text)') is null then raise exception 'Support monitoring must be installed first';end if;end $$;
create table private.support_mfa_state(
 singleton boolean primary key default true check(singleton),version uuid not null default gen_random_uuid(),
 active_id uuid,active_secret text,last_counter bigint not null default -1,recovery_hashes jsonb not null default '[]',
 pending_id uuid,pending_secret text,pending_expires timestamptz,updated_at timestamptz not null default clock_timestamp(),
 check((active_id is null)=(active_secret is null)),check((pending_id is null)=(pending_secret is null)),
 check((pending_id is null)=(pending_expires is null)),check(jsonb_typeof(recovery_hashes)='array')
);
insert into private.support_mfa_state(singleton) values(true);
create table private.support_mfa_attempts(attempted_at timestamptz not null default clock_timestamp());
create index support_mfa_attempts_time on private.support_mfa_attempts(attempted_at);
create table private.support_mfa_events(id uuid primary key default gen_random_uuid(),action text not null check(action in ('enabled','replaced','recovery_used','codes_reissued')),occurred_at timestamptz not null default clock_timestamp());
do $$ declare t text;begin foreach t in array array['support_mfa_state','support_mfa_attempts','support_mfa_events'] loop
 execute format('alter table private.%I enable row level security',t);execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);end loop;end $$;

create function private.support_mfa_valid_hashes(p_codes jsonb) returns boolean language plpgsql immutable set search_path='' as $$
begin
 if jsonb_typeof(p_codes) is distinct from 'array' or jsonb_array_length(p_codes)<>10 then return false;end if;
 return (select count(distinct h)=10 and bool_and(h ~ '^[a-f0-9]{64}$') from jsonb_array_elements_text(p_codes) h);
end $$;
revoke all on function private.support_mfa_valid_hashes(jsonb) from public,anon,authenticated,service_role;

create function public.support_mfa_state() returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('enabled',active_secret is not null,'version',version,'active_id',active_id,'active_secret',active_secret,
 'last_counter',last_counter,'recovery_remaining',jsonb_array_length(recovery_hashes),
 'pending_id',pending_id,'pending_secret',pending_secret,'pending_expires',pending_expires)
 from private.support_mfa_state where singleton;
$$;

create function public.support_mfa_gate() returns jsonb language plpgsql security definer set search_path='' as $$
declare n integer;oldest timestamptz;begin
 perform pg_advisory_xact_lock(hashtextextended('support-mfa-global-gate',0));
 delete from private.support_mfa_attempts where attempted_at<clock_timestamp()-interval '15 minutes';
 select count(*),min(attempted_at) into n,oldest from private.support_mfa_attempts;
 if n>=10 then return jsonb_build_object('allowed',false,'retry_after',greatest(1,ceil(extract(epoch from oldest+interval '15 minutes'-clock_timestamp()))));end if;
 insert into private.support_mfa_attempts default values;return jsonb_build_object('allowed',true,'retry_after',0);
end $$;

create function public.support_mfa_begin(p_expected uuid,p_pending uuid,p_secret text) returns boolean language plpgsql security definer set search_path='' as $$
declare s private.support_mfa_state;begin
 if p_pending is null or p_secret is null or length(p_secret) not between 40 and 1024 or p_secret !~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$' then raise exception 'Invalid setup';end if;
 select * into s from private.support_mfa_state where singleton for update;
 if s.version is distinct from p_expected then return false;end if;
 update private.support_mfa_state set pending_id=p_pending,pending_secret=p_secret,pending_expires=clock_timestamp()+interval '10 minutes',updated_at=clock_timestamp() where singleton;return true;
end $$;

create function public.support_mfa_enable(p_expected uuid,p_pending uuid,p_counter bigint,p_codes jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare s private.support_mfa_state;v uuid:=gen_random_uuid();tick bigint:=floor(extract(epoch from clock_timestamp())/30);begin
 if not private.support_mfa_valid_hashes(p_codes) or p_counter is null or p_counter not between tick-1 and tick+1 then raise exception 'Invalid proof';end if;
 select * into s from private.support_mfa_state where singleton for update;
 if s.version is distinct from p_expected or s.pending_id is distinct from p_pending or s.pending_expires<=clock_timestamp() or s.pending_secret is null then return null;end if;
 update private.support_mfa_state set version=v,active_id=pending_id,active_secret=pending_secret,last_counter=p_counter,recovery_hashes=p_codes,
 pending_id=null,pending_secret=null,pending_expires=null,updated_at=clock_timestamp() where singleton;
 insert into private.support_mfa_events(action) values(case when s.active_secret is null then 'enabled' else 'replaced' end);return v;
end $$;

create function public.support_mfa_claim(p_expected uuid,p_counter bigint,p_recovery_hash text) returns boolean language plpgsql security definer set search_path='' as $$
declare s private.support_mfa_state;tick bigint:=floor(extract(epoch from clock_timestamp())/30);begin
 if (p_counter is null)=(p_recovery_hash is null) then return false;end if;
 select * into s from private.support_mfa_state where singleton for update;
 if s.version is distinct from p_expected or s.active_secret is null then return false;end if;
 if p_counter is not null then
  if p_counter<=s.last_counter or p_counter not between tick-1 and tick+1 then return false;end if;
  update private.support_mfa_state set last_counter=p_counter where singleton;
 else
  if p_recovery_hash !~ '^[a-f0-9]{64}$' or not s.recovery_hashes ? p_recovery_hash then return false;end if;
  update private.support_mfa_state set recovery_hashes=recovery_hashes-p_recovery_hash where singleton;
  insert into private.support_mfa_events(action) values('recovery_used');
 end if;return true;
end $$;

create function public.support_mfa_codes(p_expected uuid,p_codes jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare s private.support_mfa_state;v uuid:=gen_random_uuid();begin
 if not private.support_mfa_valid_hashes(p_codes) then raise exception 'Invalid codes';end if;
 select * into s from private.support_mfa_state where singleton for update;
 if s.version is distinct from p_expected or s.active_secret is null then return null;end if;
 update private.support_mfa_state set version=v,recovery_hashes=p_codes,updated_at=clock_timestamp() where singleton;
 insert into private.support_mfa_events(action) values('codes_reissued');return v;
end $$;

create function public.support_mfa_cancel(p_expected uuid,p_pending uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 update private.support_mfa_state set pending_id=null,pending_secret=null,pending_expires=null where singleton and version=p_expected and pending_id=p_pending;
 return found;
end $$;

do $$ declare f text;begin foreach f in array array['support_mfa_state()','support_mfa_gate()','support_mfa_begin(uuid,uuid,text)','support_mfa_enable(uuid,uuid,bigint,jsonb)','support_mfa_claim(uuid,bigint,text)','support_mfa_codes(uuid,jsonb)','support_mfa_cancel(uuid,uuid)'] loop
 execute format('revoke all on function public.%s from public,anon,authenticated',f);execute format('grant execute on function public.%s to service_role',f);end loop;end $$;
notify pgrst,'reload schema';
commit;
