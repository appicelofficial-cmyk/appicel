const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),ts=require('typescript');
const Stripe=require('stripe');
function setup(mode){
 const env={APPICEL_MAINTENANCE_MODE:mode,STRIPE_SECRET_KEY:'sk_test_offline',STRIPE_WEBHOOK_SECRET:'whsec_offline',NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',SUPABASE_SERVICE_ROLE_KEY:'offline'};
 const state={clients:0,writes:0,inserts:0,refunds:0,status:'pending',signed:0};
 const sdk=new Stripe('sk_test_offline');
 function client(){state.clients++;return {from(table){let action='select',values;const q={};for(const method of ['select','eq','gt','lte'])q[method]=()=>q;
 q.delete=()=>{action='delete';return q};q.insert=v=>{action='insert';values=v;return q};q.update=v=>{action='update';values=v;return q};
 const result=()=>{if(action!=='select'){state.writes++;if(table==='cells'&&action==='insert')state.inserts++;if(table==='pending_cell_orders'&&action==='update')state.status=values.status;}
 return {error:null,data:table==='pending_cell_orders'?{id:'order-offline',status:state.status,cell_payload:{x:1,y:2,title:'offline',rental_days:1}}:action==='insert'?{id:'cell-offline'}:null};};
 q.single=async()=>result();q.maybeSingle=async()=>result();q.then=(yes,no)=>Promise.resolve(result()).then(yes,no);return q;}};}
 const cache={};function load(file){file=path.resolve(file);if(cache[file])return cache[file];const exports={};cache[file]=exports;
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText,{exports,process:{env},Response,URL,Date,console,require(name){
 if(name.endsWith('/admission-store'))return {admissionPaused:async()=>Boolean(state.paused)};
 if(name==='next/server')return {NextResponse:Response};
 if(name==='@supabase/supabase-js')return {createClient:client};
 if(name==='stripe')return class{constructor(){this.webhooks={constructEvent(...args){state.signed++;return sdk.webhooks.constructEvent(...args)}};this.refunds={create(){state.refunds++;throw Error('unexpected refund')}}}};
 if(name.startsWith('.'))return load(path.resolve(path.dirname(file),name+'.ts'));
 return require(name);
 }});return exports;}
 return {env,state,load};
}
// Public top-level handlers, except read-only availability and maintenance notices.
// Nested support routes have their own authenticated checks.
const dirs=fs.readdirSync('app/api').filter(x=>!['board-availability','site-announcement','site-admission','site-campaign'].includes(x)&&fs.existsSync(path.join('app/api',x,'route.ts')));
test('every published handler rejects before body, DB, storage, rate limit or Stripe in all/invalid modes',async()=>{
 for(const mode of ['all','typo'])for(const dir of dirs){const s=setup(mode);const route=s.load('app/api/'+dir+'/route.ts');for(const method of ['POST','GET'])if(route[method]){
 const r=await route[method](new Proxy({}, {get(){throw Error('request touched before gate')}}));assert.equal(r.status,503);assert.equal(r.headers.get('retry-after'),'60');assert.equal(r.headers.get('cache-control'),'no-store');assert.equal((await r.json()).code,'maintenance');assert.equal(s.state.clients,0);assert.equal(s.state.signed,0);assert.equal(s.state.writes,0);
 }}
});
test('orders phase rejects new submissions and uploads before reading a request',async()=>{for(const dir of dirs.filter(x=>!['stripe-webhook','payment-result','checkout-status','cleanup-cell-videos','cell-video','record-view','translate-content'].includes(x))){const s=setup('orders');const r=await s.load('app/api/'+dir+'/route.ts').POST(new Proxy({}, {get(){throw Error('request touched before gate')}}));assert.equal(r.status,503);assert.equal(r.headers.get('retry-after'),'60');assert.equal((await r.json()).code,'maintenance');assert.equal(s.state.clients,0)}});
test('normal and unset admit; mode is checked on each request; already admitted work can finish',async()=>{
 const s=setup('normal'),gate=s.load('lib/maintenance.ts');assert.equal(await gate.maintenanceResponse(),null);s.env.APPICEL_MAINTENANCE_MODE='all';assert.equal((await gate.maintenanceResponse()).status,503);delete s.env.APPICEL_MAINTENANCE_MODE;assert.equal(await gate.maintenanceResponse(),null);
 let finish;const pending=new Promise(r=>finish=r);const work=(async()=>{if(await gate.maintenanceResponse())return;await pending;s.state.writes++})();s.env.APPICEL_MAINTENANCE_MODE='all';finish();await work;assert.equal(s.state.writes,1);
});

test('admin pause applies to every new-submission route before touching the request',async()=>{for(const dir of dirs.filter(x=>!['stripe-webhook','payment-result','checkout-status','cleanup-cell-videos','cell-video','record-view','translate-content'].includes(x))){const s=setup('normal');s.state.paused=true;const response=await s.load('app/api/'+dir+'/route.ts').POST(new Proxy({}, {get(){throw Error('Request touched before shared gate')}}));assert.equal(response.status,503);assert.equal(s.state.clients,0);}});
