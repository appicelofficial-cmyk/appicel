'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const loader=require('./helpers/load-video-ts.cjs');
test('MP4 upload stores the first frame before readiness, reuses the same immutable asset, and never polls conversion',async()=>{
 const calls=[];let fail=true;
 const file=new File(['mp4'],'movie.MP4',{type:'video/mp4'});
 const load=loader({'./supabase':{supabase:{storage:{from:()=>({uploadToSignedUrl:async()=>{calls.push('upload');return{};}})}}},'./video-thumbnail-client':{extractFirstVideoFrame:async()=>{calls.push('extract');return new Blob(['jpeg'],{type:'image/jpeg'});}}},{File,Blob,FormData,fetch:async(url,init)=>{
  if(url.endsWith('thumbnail')){calls.push('thumbnail');return{ok:true,json:async()=>({ok:true})};}
  const body=JSON.parse(init.body);calls.push(body.action);
  if(body.action==='issue')return{ok:true,json:async()=>({id:'asset',path:'asset/video.mp4',token:'token'})};
  return{ok:!fail,json:async()=>fail?{error:'temporary'}:{ready:true}};
 }});
 const {uploadPostVideo}=load('lib/video-upload-client.ts'),draft={file,requestId:'request'};
 await assert.rejects(uploadPostVideo(draft,'premium_1d'),/temporary/);assert.equal(draft.file,file);assert.equal(draft.ready,undefined);
 fail=false;assert.equal(await uploadPostVideo(draft,'premium_1d'),'asset');
 assert.deepEqual(calls,['issue','upload','extract','thumbnail','complete','complete']);assert.equal(draft.ready,true);
 const policy=load('lib/video-policy.ts');assert.equal(policy.VIDEO_MAX_BYTES,20000000);assert.equal(policy.VIDEO_ACCEPT,'video/mp4,.mp4');
 for(const name of ['a.mov','a.avi','a.wmv'])await assert.rejects(uploadPostVideo({file:new File(['bad'],name),requestId:'other'},'premium_1d'),/MP4/);
 assert.equal(calls.length,6);
});
test('MP4 schema needs no conversion SQL and gates reservations on the saved thumbnail',async()=>{
 const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
 const db=new PGlite();try{
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
  await db.exec('create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text);alter table storage.objects enable row level security;');
  for(const f of ['202610300002_cell_reservations.sql','202611160001_cell_editing.sql','202611170001_cell_videos.sql','202611170002_video_thumbnails.sql','202612040001_mp4_thumbnail_readiness.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
  const call=async(name,args=[]) =>(await db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).rows[0].r;
  const owner='a'.repeat(64),other='b'.repeat(64),ip='c'.repeat(64);
  const asset=await call('create_video_upload',[owner,'11111111-1111-4111-8111-111111111111',100]);
  assert.equal(await call('complete_video_upload',[asset.id,owner,3]),false);
  assert.equal(await call('mark_video_thumbnail',[asset.id,other]),false);
  assert.equal(await call('mark_video_thumbnail',[asset.id,owner]),true);
  assert.equal(await call('complete_video_upload',[asset.id,owner,3]),true);
  const slot=(await call('board_availability')).slots[0],payload={...slot,title:'MP4',video_id:asset.id,is_premium:true,plan_id:'premium_1d',price_yen:250,rental_days:1,images:[],links:[]};
  const reserved=await call('reserve_checkout_cell',[payload,owner,ip,'mp4-reservation-request','https://test.invalid',null,null]);assert.equal(reserved.status,'reserved');
  const expires=Math.floor(Date.parse(reserved.order.checkout_expires_at)/1000);
  await call('attach_checkout_session',[reserved.order.id,'cs_test_mp4',expires]);
  assert.equal((await call('finish_checkout_cell',[reserved.order.id,'cs_test_mp4','pi_test_mp4',payload,250,'jpy',expires])).status,'paid');
  assert.ok((await call('play_cell_video',[(await db.query('select finalized_cell_id from public.pending_cell_orders where id::text=$1',[reserved.order.id])).rows[0].finalized_cell_id])).path);
  assert.equal((await db.query("select to_regclass('private.video_conversions') r")).rows[0].r,null);
  assert.equal((await db.query("select has_function_privilege('anon','public.mark_video_thumbnail(uuid,text)','execute') r")).rows[0].r,false);
 }finally{await db.close();}
});
