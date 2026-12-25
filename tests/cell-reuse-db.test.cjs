const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
const sql=n=>fs.readFileSync('supabase/migrations/'+n,'utf8');
async function setup(){const db=new PGlite();await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
 await db.exec("create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text);alter table storage.objects enable row level security;create table public.cleanup_blocker(cell_id uuid references public.cells(id));");
 for(const n of ['202610300002_cell_reservations.sql','202611160001_cell_editing.sql','202611170001_cell_videos.sql','202611170002_video_thumbnails.sql','202612100001_support_monitoring.sql','202612110001_support_desk.sql'])await db.exec(sql(n));
 const call=async(n,args=[])=> (await db.query('select public.'+n+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).rows[0].r;
 const slots=(await call('board_availability')).slots;
 const payload=(x=0,premium=false,days=1)=>({x,y:0,slot_id:slots.find(s=>s.x===x&&s.y===0).slot_id,title:'USD listing',author:'author',description:'body',images:[],links:[],plan_id:(premium?'premium':'normal')+'_'+days+'d',is_premium:premium,rental_days:days,currency:'usd',amount_minor:(premium?300:100)*(days===7?6:1),price_yen:0,payment_livemode:false});
 const reserve=async(p,key='usd-'+require('node:crypto').randomUUID())=>call('reserve_checkout_cell',[p,'a'.repeat(64),'b'.repeat(64),key,'https://app.invalid',null,null]);
 const finish=(o,amount=o.cell_payload.amount_minor??o.cell_payload.price_yen,currency=o.cell_payload.currency??'jpy')=>call('finish_checkout_cell',[o.id,'cs_test_'+o.id.replaceAll('-',''),'pi_'+o.id.replaceAll('-',''),o.cell_payload,amount,currency,Math.floor(Date.parse(o.checkout_expires_at)/1000)]);
 return {db,call,payload,reserve,finish};}
test('USD migration preserves warmed JPY orders, confirms all four USD tariffs and records currency without relabeling yen',async()=>{
 const h=await setup(),{db,call,payload,reserve,finish}=h;try{
  const legacy={...payload(31),price_yen:100};delete legacy.currency;delete legacy.amount_minor;delete legacy.payment_livemode;
  const old=(await reserve(legacy)).order;const warm=await finish(old);assert.equal(warm.status,'paid');
  await db.exec(sql('202612250001_usd_payments.sql'));
  assert.equal((await finish(old)).already_processed,true);const oldRecord=(await call('support_order_details',[[old.id]]))[0].history;assert.equal(oldRecord.currency,'jpy');assert.equal(oldRecord.amount_minor,100);
  let x=0;for(const premium of [false,true])for(const days of [1,7]){
   const p=payload(x++,premium,days),o=(await reserve(p)).order;assert(o);const paid=await finish(o);assert.equal(paid.status,'paid');assert.equal((await finish(o)).already_processed,true);
   const cell=(await db.query('select * from public.cells where id=$1',[paid.cell_id])).rows[0];assert.equal(cell.currency,'usd');assert.equal(cell.amount_minor,p.amount_minor);assert.equal(cell.price_yen,0);
   const history=(await call('support_order_details',[[o.id]]))[0].history;assert.equal(history.currency,'usd');assert.equal(history.amount_minor,p.amount_minor);assert.equal(history.amount_yen,null);
  }
  for(const role of ['anon','authenticated']){assert.equal((await db.query("select has_function_privilege($1,'public.reserve_checkout_cell(jsonb,text,text,text,text,text,text)','EXECUTE') r",[role])).rows[0].r,false);}
 }finally{await db.close();}});
test('USD DB rejects forged prices, currencies, free and 30-day new sales before creating holds; replay remains the original order',async()=>{
 const {db,call,payload,reserve}=await setup();try{await db.exec(sql('202612250001_usd_payments.sql'));
  for(const change of [{amount_minor:1},{currency:'jpy'},{rental_days:30},{plan_id:'normal_free_1d'},{plan_id:'premium_30d'},{is_premium:true},{payment_livemode:null}])await assert.rejects(reserve({...payload(),...change}));
  assert.equal((await db.query('select count(*) n from public.pending_cell_orders')).rows[0].n,0);
  const first=await reserve(payload(),'same-request-key-123456');const replay=await reserve({...payload(),amount_minor:1},'same-request-key-123456');assert.equal(replay.order.id,first.order.id);assert.equal(replay.order.cell_payload.amount_minor,100);
  await assert.rejects(call('save_free_cell',[payload(), 'b'.repeat(64),null,null,'a'.repeat(64)]));
 }finally{await db.close();}});
test('USD fulfillment refuses currency/amount mismatch and preserves cleanup rollback and unrelated expired rows in UTC and JST',async()=>{
 for(const zone of ['UTC','Asia/Tokyo','America/New_York']){const {db,call,payload,reserve,finish}=await setup();try{await db.exec(sql('202612250001_usd_payments.sql'));await db.query("select set_config('TimeZone',$1,false)",[zone]);
  await db.exec("insert into public.cells(x,y,title,expires_at) values(0,0,'expired','2000-01-01'),(2,2,'unrelated','2000-01-01')");
  const o=(await reserve(payload())).order,paid=await finish(o);assert.equal(paid.status,'paid');assert.equal((await db.query("select count(*) n from public.cells where title='unrelated'")).rows[0].n,1);
  for(const [amount,currency] of [[1,'usd'],[100,'jpy']]){const p=payload(3),other=(await reserve(p)).order;assert.equal((await finish(other,amount,currency)).status,'refund_required');await call('record_checkout_refund',[other.id,'re_'+other.id,'succeeded']);}
  const blocked=(await db.query("insert into public.cells(x,y,title,expires_at) values(4,0,'blocked expired','2000-01-01') returning id")).rows[0].id;await db.query('insert into public.cleanup_blocker values($1)',[blocked]);
  const bad=(await reserve(payload(4))).order;assert.equal((await finish(bad)).status,'refund_required');assert.equal((await db.query('select title from public.cells where id=$1',[blocked])).rows[0].title,'blocked expired');
 }finally{await db.close();}}
});

test('USD migration composes with private MP4 publication and preserves paid-only video access',async()=>{
 const {db,call,payload,reserve,finish}=await setup();try{
  await db.exec(sql('202612250001_usd_payments.sql'));
  const asset=await call('create_video_upload',['a'.repeat(64),'11111111-1111-4111-8111-111111111111',1000]);
  assert.equal(await call('complete_video_upload',[asset.id,'a'.repeat(64),60]),true);
  const o=(await reserve({...payload(5,true),video_id:asset.id})).order;
  assert.equal(await call('play_cell_video',['missing']),null);
  const result=await finish(o);assert.equal(result.status,'paid');assert.equal((await call('play_cell_video',[result.cell_id])).path,asset.path);
  const history=(await call('support_order_details',[[o.id]]))[0].history;assert.equal(history.has_video,true);assert.equal(history.amount_minor,300);assert.equal(history.currency,'usd');
 }finally{await db.close();}
});

test('USD postflight is green and pre-sale rollback works but refuses rollback once a USD order exists',async()=>{
 const {db,reserve,payload}=await setup();try{
  const migration=sql('202612250001_usd_payments.sql');await db.exec(migration);
  const check=(await db.query(fs.readFileSync('supabase/inspect_usd_payments.sql','utf8'))).rows[0];assert(Object.values(check).every(v=>v===true));
  await db.exec(fs.readFileSync('supabase/rollback_usd_payments_before_sales.sql','utf8'));
  assert.equal((await db.query("select to_regprocedure('private.reserve_checkout_cell_before_currency(jsonb,text,text,text,text,text,text)') r")).rows[0].r,null);
 }finally{await db.close();}
 const h=await setup();try{await h.db.exec(sql('202612250001_usd_payments.sql'));await h.reserve(h.payload());await assert.rejects(h.db.exec(fs.readFileSync('supabase/rollback_usd_payments_before_sales.sql','utf8')),/USD orders exist/);}finally{await h.db.close();}
});
