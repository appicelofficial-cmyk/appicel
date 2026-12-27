const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const loader=require('./helpers/load-video-ts.cjs');
const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
async function database(){const db=new PGlite();await db.exec('create role anon;create role authenticated;create role service_role;');const migration=fs.readFileSync('supabase/migrations/202612270001_site_admission_control.sql','utf8'),inspect=fs.readFileSync('supabase/inspect_site_admission.sql','utf8'),installer=fs.readFileSync('supabase/INSTALL_SITE_ADMISSION.sql','utf8');assert(installer.includes(migration)&&installer.endsWith(inspect));await db.exec(installer);const call=async(name,args=[])=>(await db.query('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args)).rows[0].r;return{db,call,migration};}

test('admission SQL is private/RLS with service-only RPCs; installation starts open and reruns preserve a pause',async()=>{
 const {db,call,migration}=await database();try{
  const row=(await db.query(fs.readFileSync('supabase/inspect_site_admission.sql','utf8'))).rows[0];for(const [key,value]of Object.entries(row))if(!['currently_paused','current_version'].includes(key))assert.equal(value,true,key);assert.equal(row.currently_paused,false);assert.equal(row.current_version,0);
  for(const role of ['anon','authenticated','service_role'])for(const table of ['site_admission_control','site_admission_history'])for(const permission of ['SELECT','INSERT','UPDATE','DELETE'])assert.equal((await db.query('select has_table_privilege($1,$2,$3) r',[role,'private.'+table,permission])).rows[0].r,false);
  await call('save_site_admission',[0,true]);await db.exec(migration);assert.equal(await call('site_admission_paused'),true);assert.equal((await call('site_admission_admin')).version,1);
  await db.exec('set role anon');await assert.rejects(call('site_admission_paused'));await db.exec('reset role');
 }finally{await db.close();}
});

test('pause/resume and append-only history use version conflicts, no-op retries and bounded admin history',async()=>{
 const {db,call}=await database();try{
  assert.equal(await call('site_admission_paused'),false);const first=await call('save_site_admission',[0,true]);assert.equal(first.state.version,1);assert.equal(first.state.paused,true);assert.equal(first.state.history.length,1);
  assert.equal((await call('save_site_admission',[0,false])).status,'conflict');assert.equal(await call('site_admission_paused'),true);
  assert.equal((await call('save_site_admission',[1,true])).state.version,1);assert.equal((await call('site_admission_admin')).history.length,1);
  const concurrent=await Promise.all([call('save_site_admission',[1,false]),call('save_site_admission',[1,false])]);assert.equal(concurrent.filter(r=>r.status==='saved').length,1);assert.equal(concurrent.filter(r=>r.status==='conflict').length,1);assert.equal(await call('site_admission_paused'),false);
  for(let v=2;v<14;v++)await call('save_site_admission',[v,v%2===0]);const final=await call('site_admission_admin');assert.equal(final.history.length,10);assert.equal(final.history[0].version,14);assert.equal((await db.query('select count(*) n from private.site_admission_history')).rows[0].n,14);
  for(const args of [[null,true],[-1,true],[14,null]])await assert.rejects(call('save_site_admission',args));
  await db.exec('delete from private.site_admission_control');await assert.rejects(call('site_admission_paused'));
 }finally{await db.close();}
});

const stamp='2026-12-27T00:00:00Z';const initial={paused:false,version:0,updated_at:stamp,history:[]};
function fixture(mode='normal'){
 const calls=[],state={authorized:true,error:false,conflict:false,paused:false},env={APPICEL_MAINTENANCE_MODE:mode};
 const admin={rpc:async(name,args)=>{calls.push({name,args});if(state.error)return{data:null,error:{message:'DO-NOT-EXPOSE'}};if(name==='site_admission_admin')return{data:{...initial,paused:state.paused},error:null};if(state.conflict)return{data:{status:'conflict'},error:null};state.paused=args.p_paused;return{data:{status:'saved',state:{...initial,paused:state.paused,version:1}},error:null};}};
 const load=loader({'../../../../lib/support-auth':{authorizedSupportSession:async()=>state.authorized,supportAdmin:()=>admin,SUPPORT_HEADERS:{'Cache-Control':'no-store, private'}},'../../../../lib/maintenance':{maintenanceMode:()=>['normal','orders','all'].includes(env.APPICEL_MAINTENANCE_MODE)?env.APPICEL_MAINTENANCE_MODE:'invalid'}},{Request,Headers});
 const request=(body={},origin='https://app.invalid')=>new Request('https://app.invalid/api/support/admission',{method:'POST',headers:{origin},body:JSON.stringify(body)});
 return{api:load('app/api/support/admission/route.ts'),request,calls,state,env};
}
test('admin state and changes require the existing authenticated session and same-origin bounded input',async()=>{
 const h=fixture();h.state.authorized=false;assert.equal((await h.api.GET(new Request('https://app.invalid'))).status,401);assert.equal((await h.api.POST(h.request())).status,401);assert.equal((await h.api.POST(h.request({},'https://other.invalid'))).status,403);assert.equal(h.calls.length,0);h.state.authorized=true;
 for(const body of [{paused:'true',version:0},{paused:true,version:-1},{paused:false,version:1.1},{paused:true,version:2147483648},{paused:true}])assert.equal((await h.api.POST(h.request(body))).status,400);
 assert.equal((await h.api.POST(new Request('https://app.invalid',{method:'POST',headers:{origin:'https://app.invalid'},body:'x'.repeat(1025)}))).status,413);assert.equal(h.calls.length,0);
});
test('admin changes are acknowledged only on saved results; conflicts, outages and server override do not report success',async()=>{
 const h=fixture();let r=await h.api.GET(new Request('https://app.invalid'));assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'no-store, private');assert.equal((await r.json()).effectivePaused,false);
 r=await h.api.POST(h.request({version:0,paused:true}));assert.equal(r.status,200);assert.equal((await r.json()).effectivePaused,true);assert.deepEqual(JSON.parse(JSON.stringify(h.calls.at(-1).args)),{p_expected_version:0,p_paused:true});h.state.conflict=true;assert.equal((await h.api.POST(h.request({version:0,paused:false}))).status,409);
 h.state.error=true;for(const response of [await h.api.GET(new Request('https://app.invalid')),await h.api.POST(h.request({version:1,paused:false}))]){assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/DO-NOT-EXPOSE/);}
 for(const mode of ['orders','all','typo']){const blocked=fixture(mode),get=await blocked.api.GET(new Request('https://app.invalid'));assert.equal((await get.json()).effectivePaused,true);const before=blocked.calls.length;assert.equal((await blocked.api.POST(blocked.request({version:0,paused:false}))).status,409);assert.equal(blocked.calls.length,before);}
});

test('shared pause is read afresh across instances, preserves viewing/settlement and fails closed on absent or invalid state',async()=>{
 const state={paused:false,fail:false,reads:0};const mocks={'@supabase/supabase-js':{createClient:()=>({rpc:async name=>{assert.equal(name,'site_admission_paused');state.reads++;return state.fail?{data:null,error:{}}:{data:state.paused,error:null};}})}};
 const env={NEXT_PUBLIC_SUPABASE_URL:'https://test.invalid',SUPABASE_SERVICE_ROLE_KEY:'offline',APPICEL_MAINTENANCE_MODE:'normal'},one=loader(mocks,{process:{env}})('lib/maintenance.ts'),two=loader(mocks,{process:{env}})('lib/maintenance.ts');
 assert.equal(await one.maintenanceResponse(),null);state.paused=true;assert.equal((await two.maintenanceResponse()).status,503);assert.equal((await one.maintenanceResponse()).status,503);assert.equal(await one.maintenanceResponse('view'),null);assert.equal(await one.maintenanceResponse('orders'),null);assert.equal(state.reads,3);
 state.paused=false;assert.equal(await two.maintenanceResponse(),null);state.fail=true;assert.equal((await one.maintenanceResponse()).status,503);assert.equal(await one.maintenanceResponse('view'),null);state.fail=false;state.paused='false';assert.equal((await one.maintenanceResponse()).status,503);
 env.APPICEL_MAINTENANCE_MODE='orders';const before=state.reads;assert.equal((await one.maintenanceResponse()).status,503);assert.equal(await one.maintenanceResponse('view'),null);assert.equal(state.reads,before);
 env.APPICEL_MAINTENANCE_MODE='all';assert.equal((await one.maintenanceResponse('orders')).status,503);assert.equal((await one.maintenanceResponse('view')).status,503);
});
