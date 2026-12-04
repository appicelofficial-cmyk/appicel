begin;
-- No new DB columns/RPCs. Both files use the existing private asset lifecycle.
do $$ begin
 if not exists(select 1 from storage.buckets where id='cell-videos' and public=false and file_size_limit=20971520)
   or to_regprocedure('public.play_cell_video(text)') is null then
   raise exception 'Expected private video bucket and video migration';
 end if;
end $$;
update storage.buckets set allowed_mime_types=array['video/mp4','image/jpeg'] where id='cell-videos';
commit;
