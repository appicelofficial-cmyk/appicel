const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const loader=require('./helpers/load-video-ts.cjs');
const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
async function database(){
 const db=new PGlite();await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
 for(const file of ['202610300002_cell_reservations.sql','202611160001_cell_editing.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
 await db.exec('alter table public.cells add column has_video boolean not null default false');
 for(const file of ['202612100001_support_monitoring.sql','202612110001_support_desk.sql','202612250001_usd_payments.sql','202612270002_release_campaign.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+file,'utf8'));
 const call=async(name,args=[])=>(await db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).rows[0].r;
 const payload=async(x=0,y=0)=>({x,y,slot_id:(await db.query('select slot_id from private.board_slots where x=$1 and y=$2',[x,y])).rows[0].slot_id,title:'launch',author:'a',description:'d',plan_id:'normal_1d',currency:'usd',amount_minor:0,price_yen:0,rental_days:1,is_premium:false,comments_enabled:true,image_url:'https://image.invalid/a.jpg',original_image_url:'https://image.invalid/a.jpg',images:[{image_url:'https://image.invalid/a.jpg',original_image_url:'https://image.invalid/a.jpg',sort_order:0}],links:[],viewer_id:'viewer'});
 const publish=async(x=0,y=0,owner='a',ip='b',key='request-key-123456',version=0,override={})=>call('publish_release_cell',[{...await payload(x,y),...override},owner.repeat(64),ip.repeat(64),key,version,null,null]);
 return{db,call,payload,publish};
}
test('campaign SQL preserves state on reinstall, secures RPCs/tables and serializes admin versions',async()=>{
 const h=await database();try{
  const inspect=fs.readFileSync('supabase/inspect_release_campaign.sql','utf8'),migration=fs.readFileSync('supabase/migrations/202612270002_release_campaign.sql','utf8');
  assert(fs.readFileSync('supabase/INSTALL_RELEASE_CAMPAIGN.sql','utf8').includes(migration));
  const row=(await h.db.query(inspect)).rows[0];for(const [k,v]of Object.entries(row))if(k!=='current_version')assert.equal(v,true,k);assert.equal(row.current_version,0);
  assert.equal((await h.call('save_release_campaign',[0,false])).state.version,1);assert.equal((await h.call('save_release_campaign',[0,true])).status,'conflict');
  await h.db.exec(migration);assert.equal((await h.call('release_campaign_state')).enabled,false);assert.equal((await h.call('save_release_campaign',[1,false])).state.version,1);
  const results=await Promise.all([h.call('save_release_campaign',[1,true]),h.call('save_release_campaign',[1,true])]);assert.equal(results.filter(r=>r.status==='saved').length,1);
  assert.equal((await h.call('release_campaign_admin')).history.length,2);
  await h.db.exec('set role anon');await assert.rejects(h.call('release_campaign_state'));await h.db.exec('reset role');
 }finally{await h.db.close();}
});
test('free publication lasts exactly 24h with zero USD, no payment, evidence and idempotent replay even after deletion/end',async()=>{
 const h=await database();try{
  await h.db.exec("set time zone 'Asia/Tokyo'");const first=await h.publish();assert.equal(first.status,'created');
  const c=(await h.db.query("select amount_minor,currency,plan_id,is_premium,abs(extract(epoch from((expires_at at time zone 'UTC')-clock_timestamp()))-86400)<3 duration_ok from public.cells")).rows[0];assert.equal(c.duration_ok,true);assert.equal(c.amount_minor,0);assert.equal(c.currency,'usd');assert.equal(c.plan_id,'normal_1d');assert.equal(c.is_premium,false);
  assert.equal((await h.db.query('select count(*) n from public.pending_cell_orders')).rows[0].n,0);
  const ledger=(await h.db.query('select * from private.support_orders')).rows[0];assert.equal(ledger.status,'free');assert.equal(ledger.amount_minor,0);assert.equal(ledger.stripe_session_id,null);assert(ledger.publication_start);assert(ledger.publication_end);
  assert.equal((await h.publish(1,0)).cell_id,first.cell_id);assert.equal((await h.db.query('select count(*) n from public.cells')).rows[0].n,1);
  await h.db.exec('delete from public.cells');await h.call('save_release_campaign',[0,false]);assert.equal((await h.publish(2,0)).cell_id,first.cell_id);assert.equal((await h.db.query('select count(*) n from public.cells')).rows[0].n,0);assert.equal((await h.db.query('select count(*) n from private.release_campaign_posts')).rows[0].n,1);
  assert.equal((await h.publish(2,0,'a','b','new-request-123456',0)).status,'pricing_changed');
 }finally{await h.db.close();}
});
test('atomic browser/IP quotas survive deletion; slot locks, edit priority and paid holds prevent overwrites',async()=>{
 const h=await database();try{
  for(let x=0;x<3;x++)assert.equal((await h.publish(x,0,'a','b','request-key-12345'+x)).status,'created');
  await h.db.exec('delete from public.cells');assert.equal((await h.publish(4,0,'a','c','request-key-other1')).status,'daily_limit');assert.equal((await h.publish(4,0,'d','b','request-key-other2')).status,'daily_limit');
  await h.db.exec("update private.release_campaign_posts set created_at=clock_timestamp()-interval '25 hours'");assert.equal((await h.publish(4,0,'a','b','request-key-other3')).status,'created');
  assert.equal((await h.publish(4,0,'e','f','request-key-other4')).status,'busy');
  const p=await h.payload(5,0);await h.call('edit_cell',[p.slot_id,'e'.repeat(64),'11111111-1111-4111-8111-111111111111',false]);assert.equal((await h.publish(5,0,'f','e','request-key-other5')).status,'editing_conflict');
  await h.db.exec("update private.board_slots set hold_until=clock_timestamp()+interval '5 minutes' where x=6 and y=0");assert.equal((await h.publish(6,0,'f','e','request-key-other6')).status,'busy');
  const simultaneous=await Promise.all([h.publish(7,0,'1','2','request-concurrent1'),h.publish(7,0,'3','4','request-concurrent2')]);assert.equal(simultaneous.filter(r=>r.status==='created').length,1);assert.equal(simultaneous.filter(r=>r.status==='busy').length,1);
  await assert.rejects(h.publish(8,0,'a','b','request-bad-plan-1',0,{plan_id:'premium_1d',is_premium:true}));
  await assert.rejects(h.publish(8,0,'a','b','request-bad-plan-2',0,{amount_minor:100}));
 }finally{await h.db.close();}
});
test('paid normal-day reservations require an ended campaign and exact version; existing orders and other plans are preserved',async()=>{
 const h=await database();try{
  const reserve=async(plan='normal_1d',version=0,key='paid-request-12345',x=0)=>h.call('reserve_checkout_cell',[{...await h.payload(x),plan_id:plan,amount_minor:plan==='normal_1d'?100:600,rental_days:plan==='normal_1d'?1:7,is_premium:false,payment_livemode:false,release_campaign_version:version},'a'.repeat(64),'b'.repeat(64),key,'https://app.invalid',null,null]);
  assert.equal((await reserve()).status,'pricing_changed');await h.call('save_release_campaign',[0,false]);assert.equal((await reserve()).status,'pricing_changed');const paid=await reserve('normal_1d',1);assert.equal(paid.status,'reserved');assert.equal(paid.order.cell_payload.amount_minor,100);
  await h.call('save_release_campaign',[1,true]);assert.equal((await reserve('normal_1d',1)).status,'existing');assert.equal((await h.db.query('select count(*) n from public.pending_cell_orders')).rows[0].n,1);
  const week=await h.call('reserve_checkout_cell',[{...await h.payload(1),plan_id:'normal_7d',amount_minor:600,rental_days:7,payment_livemode:false},'c'.repeat(64),'d'.repeat(64),'paid-week-12345678','https://app.invalid',null,null]);assert.equal(week.status,'reserved');assert.equal(week.order.cell_payload.amount_minor,600);
 }finally{await h.db.close();}
});

function apiFixture(){const state={enabled:true,version:0,paused:false,authorized:true,result:'created',fail:false},calls=[];
 const admin={rpc:async(name,args)=>{calls.push({name,args});if(state.fail)return{error:{message:'PRIVATE'},data:null};if(name==='publish_release_cell')return{data:{status:state.result,cell_id:'test-cell'},error:null};if(name==='release_campaign_admin')return{data:{enabled:state.enabled,version:state.version,updated_at:'2026-12-27T00:00:00Z',history:[]},error:null};if(name==='save_release_campaign'){if(args.p_expected_version!==state.version)return{data:{status:'conflict'},error:null};state.enabled=args.p_enabled;state.version++;return{data:{status:'saved',state:{enabled:state.enabled,version:state.version,updated_at:'2026-12-27T00:00:00Z',history:[]}},error:null};}throw Error('Unexpected '+name);}};
 const load=loader({'../../../lib/maintenance':{maintenanceResponse:async()=>state.paused?Response.json({code:'maintenance'},{status:503}):null},'../../../lib/campaign-store':{releaseCampaign:async()=>{if(state.fail)throw Error('PRIVATE');return{enabled:state.enabled,version:state.version};}},'../../../lib/checkout-owner':{checkoutOwner:()=> 'a'.repeat(64),sameOrigin:r=>r.headers.get('origin')===new URL(r.url).origin},'../../../lib/posting-rate-limit':{reservePostingAttempt:async(_r,scope)=>{calls.push({scope});return{ok:true,admin,ipHash:'b'.repeat(64)};},POSTING_UNAVAILABLE:'unavailable'},'../../../lib/stripe-config':{stripeSecretKey:()=>{throw Error('Stripe must not be touched');},expectedStripeLivemode:()=>{throw Error('Stripe must not be touched');},stripeClient:()=>{throw Error('Stripe must not be touched');}},'../../../../lib/support-auth':{authorizedSupportSession:async()=>state.authorized,supportAdmin:()=>admin,SUPPORT_HEADERS:{'Cache-Control':'no-store, private'}}},{Request,Headers});
 const body={x:0,y:0,title:'test',planId:'normal_1d',checkoutAttemptId:'request-key-123456',slotId:'11111111-1111-4111-8111-111111111111',priceQuote:{version:0,amountMinor:0},images:[{image_url:'https://image.invalid/a.jpg'}],links:[]};
 const request=(value=body,origin='https://app.invalid')=>new Request('https://app.invalid/api/create-checkout-session',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(value)});
 return{state,calls,body,request,post:()=>load('app/api/create-checkout-session/route.ts'),admin:()=>load('app/api/support/campaign/route.ts')};
}
test('free API never touches Stripe, obeys maintenance, validates displayed prices and fails closed without leaking secrets',async()=>{
 const h=apiFixture();let r=await h.post().POST(h.request());assert.equal(r.status,200);assert.equal((await r.json()).status,'created');assert.equal(h.calls[0].scope,'create-cell');assert.equal(h.calls[1].args.p_payload.amount_minor,0);assert.equal(h.calls[1].args.p_payload.rental_days,1);assert.equal(h.calls[1].args.p_payload.comments_enabled,true);
 h.calls.length=0;h.state.paused=true;assert.equal((await h.post().POST(h.request())).status,503);assert.equal(h.calls.length,0);h.state.paused=false;
 assert.equal((await h.post().POST(h.request(h.body,'https://other.invalid'))).status,403);
 for(const quote of [undefined,{version:0,amountMinor:100},{version:1,amountMinor:0}])assert.equal((await h.post().POST(h.request({...h.body,priceQuote:quote}))).status,409);
 h.state.enabled=false;h.state.version=1;assert.equal((await h.post().POST(h.request())).status,409);assert.equal(h.calls.length,0);
 h.state.enabled=true;h.state.version=0;h.state.result='pricing_changed';assert.equal((await h.post().POST(h.request())).status,409);h.state.result='daily_limit';assert.equal((await h.post().POST(h.request())).status,429);
 h.state.fail=true;r=await h.post().POST(h.request());assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/PRIVATE/);
});
test('admin campaign requires MFA session, same origin and bounded boolean/version input; conflicting saves cannot overwrite',async()=>{
 const h=apiFixture(),api=h.admin();h.state.authorized=false;assert.equal((await api.GET(h.request())).status,401);assert.equal((await api.POST(h.request({enabled:false,version:0}))).status,401);h.state.authorized=true;
 assert.equal((await api.POST(h.request({enabled:false,version:0},'https://other.invalid'))).status,403);
 for(const value of [{enabled:'false',version:0},{enabled:false,version:-1},{enabled:false,version:1.2}])assert.equal((await api.POST(h.request(value))).status,400);
 assert.equal((await api.POST(h.request({enabled:false,version:0}))).status,200);assert.equal((await api.POST(h.request({enabled:true,version:0}))).status,409);
 h.state.fail=true;const r=await api.GET(h.request());assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/PRIVATE/);
});
test('campaign translations cover all 18 locales and regular plan prices remain intact',()=>{
 const load=loader(),{LANGUAGES,translateUi}=load('lib/i18n.ts'),{campaignCatalogRows}=load('lib/i18n-campaign-catalog.ts');
 for(const row of campaignCatalogRows){assert.equal(row.length,LANGUAGES.length,row[0]);for(const {code}of LANGUAGES)assert(translateUi(code,row[0]).trim());}
 assert.deepEqual(Object.values(load('lib/plans.ts').PLANS).map(p=>p.amountMinor),[100,600,300,1800]);
});

test('campaign installer stops before changes when USD columns or functions are missing',async()=>{
 const db=new PGlite();try{
  await db.exec('create schema private;create table public.cells(id text);create table private.support_orders(order_id text)');
  await assert.rejects(db.exec(fs.readFileSync('supabase/INSTALL_RELEASE_CAMPAIGN.sql','utf8')),/USD payment migration/);await db.exec('rollback');
  assert.equal((await db.query("select to_regclass('private.release_campaign') r")).rows[0].r,null);
  assert.equal((await db.query("select to_regprocedure('public.publish_release_cell(jsonb,text,text,text,integer,text,text)') r")).rows[0].r,null);
 }finally{await db.close();}
});
test('test-only prerequisite repairs a pre-USD campaign installation atomically while preserving old data and its reservation guard',async()=>{
 const db=new PGlite();try{
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
  await db.exec('create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(bucket_id text);alter table storage.objects enable row level security;');
  for(const f of ['202610300002_cell_reservations.sql','202611160001_cell_editing.sql','202611170001_cell_videos.sql','202611170002_video_thumbnails.sql','202612040001_mp4_thumbnail_readiness.sql','202612100001_support_monitoring.sql','202612110001_support_desk.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
  // Reproduce the already-installed historical version that lacked the preflight.
  const campaign=fs.readFileSync('supabase/migrations/202612270002_release_campaign.sql','utf8').replace(/do \$campaign_preflight\$[\s\S]*?end \$campaign_preflight\$;/,'');await db.exec(campaign);
  await db.exec("insert into public.cells(x,y,title,price_yen,expires_at) values(31,31,'existing test data',123,(clock_timestamp()+interval '1 day') at time zone 'UTC')");
  const prerequisite=fs.readFileSync('supabase/INSTALL_RELEASE_CAMPAIGN_TEST_CURRENCY.sql','utf8');await db.exec(prerequisite);
  assert.deepEqual((await db.query('select currency,amount_minor,price_yen from public.cells where x=31')).rows[0],{currency:'jpy',amount_minor:123,price_yen:123});
  const slot=(await db.query('select slot_id from private.board_slots where x=0 and y=0')).rows[0].slot_id,p={x:0,y:0,slot_id:slot,plan_id:'normal_1d',title:'free',price_yen:0,amount_minor:0,currency:'usd',rental_days:1,is_premium:false,comments_enabled:true,images:[{image_url:'i',original_image_url:'i'}],links:[]};
  let r=await db.query('select public.publish_release_cell($1,$2,$3,$4,0,null,null) r',[p,'a'.repeat(64),'b'.repeat(64),'request-key-test-123']);assert.equal(r.rows[0].r.status,'created');assert.deepEqual((await db.query('select amount_minor,currency from public.cells where x=0')).rows[0],{amount_minor:0,currency:'usd'});
  r=await db.query('select public.reserve_checkout_cell($1,$2,$3,$4,$5,null,null) r',[{...p,amount_minor:100},'c'.repeat(64),'d'.repeat(64),'paid-request-12345','https://app.invalid']);assert.equal(r.rows[0].r.status,'pricing_changed');
  await assert.rejects(db.exec(prerequisite),/stop and review/);await db.exec('rollback');
  assert.equal((await db.query('select count(*) n from public.cells')).rows[0].n,2);
 }finally{await db.close();}
});
