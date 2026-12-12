const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('scripts/verify-security-schema.cjs','utf8').replace(/main\(\);\s*$/,'globalThis.done=main();');
async function check({optionalPresent=false,exposed=false,unexpectedMissing=false}={}){
 const paths=Object.fromEntries(['consume_user_delete_attempt','record_cell_view','support_session_active','support_session_revoke'].map(n=>['/rpc/'+n,{}]));
 for(const table of ['cell_delete_passwords','free_cell_posts','pending_cell_orders'])paths['/'+table]={};
 if(optionalPresent)paths['/image_upload_logs']={};
 const output=[],errors=[],writes=[],process={argv:['node','check','fixture.json'],exitCode:0};
 const context={process,Buffer,AbortSignal,console:{log:s=>output.push(JSON.parse(s)),error:s=>errors.push(s)},require:name=>{
  if(name==='node:fs')return {readFileSync:()=>JSON.stringify({NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon-fixture',SUPABASE_SERVICE_ROLE_KEY:'service-fixture'}),mkdirSync:()=>{},writeFileSync:(_,value)=>writes.push(JSON.parse(value))};
  if(name==='./sandbox-support/sandbox-guard.cjs')return {REF:'fixture',validateSettings:()=>{}};
  return require(name);
 },fetch:async(url,init)=>{
  const p=new URL(url).pathname.replace('/rest/v1/',''),anon=init.headers.apikey==='anon-fixture';
  if(p==='')return Response.json({paths});
  if(p.startsWith('rpc/'))return anon?Response.json({code:'42501'},{status:401}):Response.json(true);
  if(['cell_delete_passwords','free_cell_posts','pending_cell_orders','image_upload_logs'].includes(p)){
   if((p==='image_upload_logs'&&!optionalPresent)||(p==='pending_cell_orders'&&unexpectedMissing))return Response.json({code:'PGRST205'},{status:404});
   return exposed?Response.json([]):Response.json({code:'42501'},{status:401});
  }
  return Response.json([]);
 }};
 vm.runInNewContext(source,context);await context.done;return {output,errors,writes,exitCode:process.exitCode};
}
test('schema verification accepts an absent optional legacy log only when both schema and endpoint omit it',async()=>{
 const absent=await check();assert.equal(absent.exitCode,0);assert.equal(absent.output[0].privateReadsDenied,3);assert.deepEqual(absent.output[0].optionalTablesNotExposed,['image_upload_logs']);assert.equal(absent.writes.length,1);
 const present=await check({optionalPresent:true});assert.equal(present.exitCode,0);assert.equal(present.output[0].privateReadsDenied,4);assert.deepEqual(present.output[0].optionalTablesNotExposed,[]);
});
test('schema verification still fails on readable private tables or missing required tables',async()=>{
 for(const options of [{exposed:true},{unexpectedMissing:true}]){const r=await check(options);assert.equal(r.exitCode,1);assert.equal(r.writes.length,0);assert.equal(r.output.length,0);assert.match(r.errors[0],/private-denial/);}
});
