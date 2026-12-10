const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
async function setup(){
 const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table public.cells(id text primary key,title text,x integer,y integer,image_url text,expires_at timestamp without time zone,has_video boolean);
 create table public.cell_images(cell_id text,image_url text,original_image_url text);
 create table public.pending_cell_orders(id text primary key,status text,cell_payload jsonb,finalized_cell_id text,stripe_session_id text,stripe_payment_intent text,refund_id text,refund_status text,error_message text,password_hash text,owner_hash text);
 insert into public.cells values('cell-old','old title',1,2,'https://image.invalid/old.jpg',(clock_timestamp()+interval '1 day') at time zone 'UTC',false);
 insert into public.pending_cell_orders values('old-order','paid','{"title":"old title","x":1,"y":2,"price_yen":250,"rental_days":1}','cell-old','cs_test_old','pi_old',null,null,null,'DO-NOT-EXPOSE-PASSWORD','DO-NOT-EXPOSE-OWNER');`);
 await db.exec(fs.readFileSync('supabase/migrations/202612100001_support_monitoring.sql','utf8'));return db;
}
test('support ledger captures publication, survives deletion, hides private credentials and leaves original orders intact',async()=>{
 const db=await setup();try{
  let rows=(await db.query("select public.support_order_details(array['old-order']) r")).rows[0].r;
  assert.equal(rows[0].history.source,'backfill');assert.ok(rows[0].history.publication_start);assert.doesNotMatch(JSON.stringify(rows),/DO-NOT-EXPOSE/);
  assert.equal((await db.query('select count(*) n from public.pending_cell_orders')).rows[0].n,1);
  await db.exec(`insert into public.pending_cell_orders(id,status,cell_payload) values('new-order','pending','{"title":"new title","x":3,"y":4,"price_yen":100,"rental_days":1}');
  insert into public.cells values('cell-new','new title',3,4,'https://image.invalid/new.jpg',(clock_timestamp()+interval '1 day') at time zone 'UTC',true);
  update public.pending_cell_orders set status='paid',finalized_cell_id='cell-new',stripe_session_id='cs_test_new',stripe_payment_intent='pi_new' where id='new-order';`);
  const before=(await db.query("select public.support_order_details(array['new-order']) r")).rows[0].r[0];
  assert.equal(before.history.has_video,true);assert.equal(before.history.source,'order_trigger');assert.equal(before.current.status,'paid');
  await db.exec("delete from public.cells where id='cell-new';delete from public.pending_cell_orders where id='new-order';");
  const after=(await db.query("select public.support_order_details(array['new-order']) r")).rows[0].r[0];
  assert.equal(after.current,null);assert.equal(after.cell,null);assert.equal(after.history.publication_start,before.history.publication_start);assert.ok(after.history.order_deleted_at);
  const events=(await db.query("select public.support_case_evidence('new-order') r")).rows[0].r.events;assert.ok(events.some(e=>e.kind==='cell_removed'));assert.ok(events.some(e=>e.kind==='order_removed'));
  await db.exec(fs.readFileSync('supabase/rollback_support_monitoring.sql','utf8'));
  assert.equal((await db.query('select count(*) n from private.support_orders')).rows[0].n,2);
 }finally{await db.close();}
});
test('monitoring stores global heartbeats and cell transitions, deduplicates replays, and keeps missing coverage explicit',async()=>{
 const db=await setup();try{
  const now=Date.now()-20*60000,origin='https://www.appicel.com',token='A'.repeat(43);let seq=0;
  await db.query('select public.support_configure_monitor($1,false)',[require('node:crypto').createHash('sha256').update(token).digest('hex')]);
  const sample=(target,status,minute)=>({id:'00000000-0000-4000-8000-'+String(++seq).padStart(12,'0'),target,status,reason:status==='ok'?'healthy':'image_http',observed_at:new Date(now+minute*60000).toISOString(),http_status:status==='ok'?200:503,elapsed_ms:100});
  const record=async samples=>(await db.query('select public.support_record_observations($1,$2,$3) n',[origin,samples,token])).rows[0].n;
  const initial=[sample('site','ok',0),sample('cell:cell-old','ok',0)];assert.equal(await record(initial),2);assert.equal(await record(initial),0);
  assert.equal(await record([sample('site','ok',5),sample('cell:cell-old','ok',5)]),1);
  assert.equal(await record([sample('site','ok',10),sample('cell:cell-old','failed',10)]),2);
  assert.equal(await record([sample('site','ok',15),sample('cell:cell-old','failed',15)]),1);
  assert.equal((await db.query("select count(*) n from private.display_observations where target='cell:cell-old'")).rows[0].n,2);
  await assert.rejects(record([]));
  await assert.rejects(record([sample('cell:cell-old','ok',16)]));
  const invalid=sample('cell:cell-old','failed',16);invalid.http_status=999;await assert.rejects(record([sample('site','ok',16),invalid]));
  // A compressed transition can predate the case's period by more than ten minutes.
  await db.query("update private.support_orders set publication_start=$1 where order_id='old-order'",[new Date(now+25*60000).toISOString()]);
  const evidence=(await db.query("select public.support_case_evidence('old-order') r")).rows[0].r;
  assert.ok(evidence.observations.some(s=>s.target==='cell:cell-old'&&s.status==='failed'));
  await db.exec("update public.cells set image_url='https://image.invalid/edited.jpg' where id='cell-old'");
  const manifest=(await db.query('select public.support_monitor_manifest($1) r',[token])).rows[0].r;
  assert.equal(manifest.posts[0].image_url,'https://image.invalid/edited.jpg');assert.ok(manifest.posts[0].image_urls.includes('https://image.invalid/edited.jpg'));
  await assert.rejects(db.query('select public.support_record_observations($1,$2,$3)',['https://other.invalid',[sample('site','ok',16)],token]));
  const future=sample('site','ok',100);await assert.rejects(record([future]));
  for(const name of ['support_monitor_manifest(text)','support_record_observations(text,jsonb,text)','support_monitor_settings()','support_configure_monitor(text,boolean)','support_order_details(text[])','support_case_evidence(text)','consume_support_login_attempt(text)']){
   for(const role of ['anon','authenticated'])assert.equal((await db.query('select has_function_privilege($1,$2,$3) ok',[role,'public.'+name,'execute'])).rows[0].ok,role==='anon'&&['support_monitor_manifest(text)','support_record_observations(text,jsonb,text)'].includes(name));
   assert.equal((await db.query('select has_function_privilege($1,$2,$3) ok',['service_role','public.'+name,'execute'])).rows[0].ok,true);
  }
  await db.exec('set role anon');await assert.rejects(db.query('select * from private.support_orders'));await assert.rejects(db.query("select public.support_monitor_manifest('wrong-token')"));assert.ok((await db.query('select public.support_monitor_manifest($1) r',[token])).rows[0].r.posts.length);await db.exec('reset role');
 }finally{await db.close();}
});

test('history hooks preserve the existing atomic reservation, publication, replay and refund-required paths',async()=>{
 const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');const db=new PGlite();
 try{
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
  for(const name of ['202610300002_cell_reservations.sql','202611160001_cell_editing.sql','202612100001_support_monitoring.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+name,'utf8'));
  const call=async(name,args=[])=>(await db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).rows[0].r;
  const slot=(await call('board_availability')).slots[0],payload={slot_id:slot.slot_id,x:slot.x,y:slot.y,title:'paid post',plan_id:'premium_1d',price_yen:250,rental_days:1,is_premium:true,images:[{image_url:'image.jpg',original_image_url:'original.jpg',sort_order:0}],image_url:'image.jpg',links:[]};
  const order=(await call('reserve_checkout_cell',[payload,'a'.repeat(64),'b'.repeat(64),'support-test-request','https://app.invalid',null,null])).order;
  const expires=Math.floor(Date.parse(order.checkout_expires_at)/1000);await call('attach_checkout_session',[order.id,'cs_support_test',expires]);
  const finish=()=>call('finish_checkout_cell',[order.id,'cs_support_test','pi_support_test',payload,250,'jpy',expires]);
  const first=await finish();assert.equal(first.status,'paid');assert.equal((await finish()).already_processed,true);
  const h=(await call('support_order_details',[[order.id]]))[0];assert.equal(h.history.cell_id,first.cell_id);assert.equal(h.history.amount_yen,250);assert.equal(h.history.image_urls.length,2);
  assert.equal((await call('board_availability')).holds.length,0);
  await db.query('delete from public.cells where id::text=$1',[first.cell_id]);assert.ok((await call('support_order_details',[[order.id]]))[0].history.publication_start);
  const second=(await call('reserve_checkout_cell',[payload,'c'.repeat(64),'d'.repeat(64),'support-test-refund','https://app.invalid',null,null])).order;
  const exp2=Math.floor(Date.parse(second.checkout_expires_at)/1000);assert.equal((await call('finish_checkout_cell',[second.id,'cs_refund_test','pi_refund_test',payload,1,'jpy',exp2])).status,'refund_required');
  await call('record_checkout_refund',[second.id,'re_test','pending']);const refund=(await call('support_order_details',[[second.id]]))[0];assert.equal(refund.history.status,'cell_taken_refunded');assert.equal(refund.current.refund_status,'pending');assert.equal(refund.history.publication_start,null);
  for(let i=0;i<5;i++)assert.equal((await call('consume_support_login_attempt',['f'.repeat(64)])).allowed,true);
  assert.equal((await call('consume_support_login_attempt',['f'.repeat(64)])).allowed,false);
 }finally{await db.close();}
});
