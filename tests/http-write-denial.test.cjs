const {test}=require('node:test');const assert=require('node:assert/strict');
const {classify,run}=require('../scripts/verify-test-http-write-denial.cjs');
const ref='axvkqoehexqjfwapnfwt';
const key=role=>'e30.'+Buffer.from(JSON.stringify({ref,role})).toString('base64url')+'.signature';
const settings={NEXT_PUBLIC_SUPABASE_ANON_KEY:key('anon'),SUPABASE_SERVICE_ROLE_KEY:key('service_role'),
 STRIPE_SECRET_KEY:'sk_test_abcdefghijklmnop',STRIPE_WEBHOOK_SECRET:'',ADMIN_DELETE_KEY:''};
test('only explicit authorization errors pass, never malformed/missing-target errors',()=>{
 assert.equal(classify(401,{code:'42501',message:'permission denied for table cells'}),'PERMISSION_DENIED');
 assert.equal(classify(403,{code:'42501',message:'permission denied for function save_free_cell'}),'PERMISSION_DENIED');
 assert.equal(classify(400,{statusCode:'403',message:'new row violates row-level security policy'},true),'PERMISSION_DENIED');
 for(const [s,b,storage] of [[400,{code:'22P02',message:'invalid input'}], [404,{code:'PGRST202'}],
 [400,{statusCode:'404',message:'Bucket not found'},true],[401,{message:'Invalid JWT'}],[403,{code:'42501',message:'unknown'}]])
 assert.equal(classify(s,b,storage),'NOT_PROVEN_STOP');
 assert.equal(classify(201,{}),'UNEXPECTED_SUCCESS_STOP');
});
function mock(success=false){const calls=[];return {calls,fetch:async(url,options)=>{
 assert.equal(url.origin,'https://'+ref+'.supabase.co');assert.equal(options.redirect,'error');
 calls.push({route:url.pathname,options});let status=200,data=[];
 if(url.pathname.endsWith('board_availability'))data={cells:[],holds:[]};
 else if(url.pathname==='/storage/v1/bucket/cell-images')data={id:'cell-images',allowed_mime_types:['image/png']};
 else if(options.method==='POST'){
  assert.equal(options.headers.Authorization,'Bearer '+settings.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  status=success?201:403;data=success?{}:url.pathname.startsWith('/storage/')?
   {statusCode:'403',message:'new row violates row-level security policy'}:{code:'42501',message:'permission denied for table or function'};
 }
 return {status,json:async()=>data};}}}
test('real paths, unique fixtures, service only for read preflights, no token substitution or response leakage',async()=>{
 const m=mock();const report=await run(settings,m.fetch);
 assert.equal(report.completed,true);assert.equal(report.authenticated,'NOT_TESTED_NO_REAL_TOKEN');
 assert.equal(report.checks.filter(c=>c.result==='PERMISSION_DENIED').length,4);
 assert.equal(m.calls.filter(c=>c.options.method==='POST'&&!c.route.endsWith('board_availability')).length,4);
 for(const value of Object.values(settings))if(value)assert.ok(!JSON.stringify(report).includes(value));
});
test('unexpected first success stops immediately with identifiers and no cleanup',async()=>{
 const m=mock(true);const report=await run(settings,m.fetch);
 assert.equal(report.completed,undefined);assert.ok(report.syntheticIdentifiers.cellId);
 assert.equal(report.checks.at(-1).result,'UNEXPECTED_SUCCESS_STOP');
 assert.equal(m.calls.filter(c=>c.options.method==='POST'&&!c.route.endsWith('board_availability')).length,1);
 assert.equal(m.calls.filter(c=>['PATCH','DELETE'].includes(c.options.method)).length,0);
});
