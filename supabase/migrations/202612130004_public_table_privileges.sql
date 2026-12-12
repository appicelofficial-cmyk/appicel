begin;
-- RLS continues to decide which rows are visible; these grants cap the actions.
do $$ declare t text;begin
  foreach t in array array['cells','cell_views','cell_images','cell_links','comments','cell_delete_passwords','free_cell_posts','image_upload_logs','pending_cell_orders'] loop
    if to_regclass('public.'||t) is not null then
      execute format('revoke all on table public.%I from public,anon,authenticated',t);
      if t=any(array['cells','cell_views','cell_images','cell_links','comments']) then
        execute format('grant select on table public.%I to anon,authenticated',t);
      end if;
    end if;
  end loop;
end $$;
notify pgrst,'reload schema';
commit;
