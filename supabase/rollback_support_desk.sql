-- Disable the new desk API only. Keep incidents, requests and audit evidence.
-- Return the application to the previous release separately.
begin;
do $$ declare f text;begin
 foreach f in array array['support_incident_save(uuid,integer,jsonb,uuid)','support_incidents_list(jsonb,integer)','support_monitor_failures(integer)',
 'support_incident_targets(uuid,text,integer,text,timestamp with time zone)','support_request_save(uuid,integer,jsonb,uuid)',
 'support_requests_list(jsonb,jsonb,integer)','support_request_detail(uuid)','support_request_bulk(jsonb,text,text,uuid)','support_start_incident_review(uuid,text[],uuid)'] loop
  execute format('revoke all on function public.%s from service_role,anon,authenticated,public',f);
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
