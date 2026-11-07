'use strict';
// Deliberately no dotenv, DATABASE_URL, PG* defaults or Supabase client.
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID, createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const diagnostic = require('./reservation-diagnostics.cjs');
const {tlsOptions}=require('./reservation-tls.cjs');
let failureStage='configuration';
const ROOT = path.resolve(__dirname, '..');
const hash = x => createHash('sha256').update(x).digest('hex');
function loadConfig(file) {
  const c = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(c.projectName, 'appicel-test', 'Project must explicitly be appicel-test');
  assert.match(c.projectRef, /^[a-z]{20}$/);
  // Direct endpoint only: no pooler, aliases, connection strings or autodetection.
  assert.equal(c.host, `db.${c.projectRef}.supabase.co`);
  assert.equal(c.port, 5432); assert.equal(c.database, 'postgres'); assert.equal(c.user, 'postgres');
  assert.equal(c.allowedTarget, `appicel-test:${c.projectRef}:${c.host}:5432/postgres`);
  if(c.caFile!==undefined){assert.equal(typeof c.caFile,'string');assert.ok(c.caFile.trim());assert.ok(!c.caFile.includes('://'));}
  assert.deepEqual(Object.keys(c).sort(), ['projectName','projectRef','host','port','database','user','allowedTarget',...(c.caFile!==undefined?['caFile']:[])].sort());
  return c;
}
function makeManifest(runId=randomUUID()) {
  assert.match(runId,/^[0-9a-f-]{36}$/);
  const tag=`concurrency-${runId}`;
  const specs=[['hold-hold',['hold','hold'],1,'busy'],['free-free',['free','free'],1,'busy'],
    ['hold-free',['hold','free'],1,'busy'],['free-hold',['free','hold'],1,'busy'],
    ['owner-limit',['hold','hold'],1,'owner_limit'],['ip-limit',Array(7).fill('hold'),5,'ip_limit']];
  let next=0;
  const scenarios=specs.map(([name,kinds,wins,loser])=>{
   const base=next;next+=name.includes('limit')?kinds.length:1;
   return {name,wins,loser,
    jobs:kinds.map((kind,i)=>{const shared=base+(name.includes('limit')?i:0);
      return {kind,x:shared,y:0,owner:hash(`${tag}:${name}:owner:${name==='owner-limit'?0:i}`),
        ip:hash(`${tag}:${name}:ip:${name==='ip-limit'?0:i}`),key:`${runId}-${name}-${i}`,
        payload:{x:shared,y:0,title:'synthetic concurrency test',author:'SQL test',description:tag,
          viewer_id:`${tag}:${name}:${i}`,plan_id:kind==='free'?'normal_free_1d':'normal_1d',
          price_yen:kind==='free'?0:100,rental_days:1,is_premium:false,has_delete_password:false,
          comments_enabled:true,images:[],links:[]}};
    })};
  });
  return {runId,tag,scenarios};
}
async function rpc(c,j) {
 const q=j.kind==='free'
  ? ['select public.save_free_cell($1::jsonb,$2::text,null::text,null::text) r',[j.payload,j.ip]]
  : ['select public.reserve_checkout_cell($1::jsonb,$2::text,$3::text,$4::text,$5::text,null::text,null::text) r',[j.payload,j.owner,j.ip,j.key,'https://example.invalid']];
 return (await c.query(...q)).rows[0].r;
}
function checkResults(s,results) {
 assert.equal(results.length,s.jobs.length);
 assert.equal(results.filter(r=>['created','reserved'].includes(r.status)).length,s.wins,'Winner count');
 assert.equal(results.filter(r=>r.status===s.loser).length,s.jobs.length-s.wins,'Loser count');
 for(let i=0;i<results.length;i++) {
  const r=results[i];
  if(r.status==='created'){assert.equal(s.jobs[i].kind,'free');assert.ok(r.cell_id);}
  if(r.status==='reserved'){assert.equal(s.jobs[i].kind,'hold');assert.ok(r.order?.id);}
 }
}
async function overlap(admin,pids,gatePid) {
 const deadline=Date.now()+8000;
 while(Date.now()<deadline) {
  // A row-lock queue can include worker -> worker -> gate blocking chains.
  const {rows}=await admin.query(`with recursive chain(root,pid,trail) as (
   select p,p,array[p] from unnest($1::int[]) p
   union all select c.root,b.pid,c.trail||b.pid from chain c
   cross join lateral unnest(pg_blocking_pids(c.pid)) b(pid) where not b.pid=any(c.trail)
  ) select a.pid,a.xact_start::text,a.state,a.wait_event_type,
   exists(select 1 from chain where root=a.pid and pid=$2) as gated
   from pg_stat_activity a where a.pid=any($1::int[])`,[pids,gatePid]);
  if(rows.length===pids.length && rows.every(r=>r.gated && r.xact_start && r.state==='active' && r.wait_event_type==='Lock'))return rows;
  await new Promise(r=>setTimeout(r,50));
 }
 throw new Error('overlap-not-proven');
}
async function scenario(admin,connect,s) {
 const gate=await connect(); const workers=[]; const pending=[];
 try {
  for(const j of s.jobs)workers.push(await connect());
  const all=[gate,...workers];
  const pids=await Promise.all(all.map(async c=>(await c.query('select pg_backend_pid() pid')).rows[0].pid));
  assert.equal(new Set(pids).size,all.length,'Separate PostgreSQL backends required');
  await gate.query('begin');
  for(const x of [...new Set(s.jobs.map(j=>j.x))].sort((a,b)=>a-b))
    await gate.query('select 1 from private.board_slots where x=$1 and y=0 for update',[x]);
  for(const c of workers){
   await c.query('begin isolation level read committed');
   await c.query('set local role service_role');
   assert.equal((await c.query('select current_user r')).rows[0].r,'service_role');
  }
  // Every promise handles its own rejection immediately and commits independently.
  for(let i=0;i<workers.length;i++)pending.push((async()=>{
   try {const r=await rpc(workers[i],s.jobs[i]);await workers[i].query('commit');return {r};}
   catch(e){await workers[i].query('rollback').catch(()=>{});return {error:true};}
  })());
  const evidence=await overlap(admin,pids.slice(1),pids[0]);
  // All RPCs are running in open transactions and blocked before gate release.
  console.log(JSON.stringify({scenario:s.name,backendPids:pids,overlap:evidence}));
  await gate.query('commit');
  const outcomes=await Promise.all(pending); assert.ok(outcomes.every(o=>!o.error),'RPC/commit failure');
  const results=outcomes.map(o=>o.r);checkResults(s,results);
  await verify(admin,s,results);
  console.log(JSON.stringify({scenario:s.name,statuses:results.map(r=>r.status),consistent:true}));
 } finally {
  await gate.query('rollback').catch(()=>{});
  await Promise.allSettled(pending);
  await Promise.allSettled([gate,...workers].map(c=>c.end()));
 }
}
async function verify(c,s,results) {
 const jobs=s.jobs; const owners=jobs.map(j=>j.owner), viewers=jobs.map(j=>j.payload.viewer_id);
 const orders=(await c.query('select * from public.pending_cell_orders where owner_hash=any($1::text[])',[owners])).rows;
 const cells=(await c.query("select *, extract(epoch from (expires_at at time zone 'UTC'))*1000 as expiry_ms from public.cells where viewer_id=any($1::text[])",[viewers])).rows;
 const history=(await c.query('select * from public.free_cell_posts where viewer_id=any($1::text[])',[viewers])).rows;
 const slots=(await c.query('select * from private.board_slots where x=any($1::int[]) and y=0',[jobs.map(j=>j.x)])).rows;
 const holds=results.filter(r=>r.status==='reserved'), free=results.filter(r=>r.status==='created');
 assert.equal(orders.length,holds.length);assert.equal(cells.length,free.length);assert.equal(history.length,free.length);
 assert.equal(slots.length,new Set(jobs.map(j=>j.x)).size);
 for(let i=0;i<jobs.length;i++) {
  const j=jobs[i],r=results[i],slot=slots.find(t=>t.x===j.x);
  if(r.status==='reserved'){
   const o=orders.find(o=>o.id===r.order.id);assert.ok(o);assert.equal(o.status,'pending');
   assert.equal(o.owner_hash,j.owner);assert.equal(o.request_key,j.key);assert.deepEqual(o.cell_payload,j.payload);
   assert.equal(slot.order_id,o.id);assert.equal(slot.owner_hash,j.owner);assert.equal(slot.ip_hash,j.ip);
   assert.equal(new Date(slot.hold_until).getTime(),new Date(o.hold_until).getTime());
   assert.ok(new Date(slot.hold_until).getTime()>Date.now());assert.equal(slot.cell_id,null);assert.equal(slot.cell_expires_at,null);
  } else if(r.status==='created') {
   const post=cells.find(c=>c.id===r.cell_id);assert.ok(post);assert.equal(post.x,j.x);assert.equal(post.y,j.y);
   assert.equal(post.viewer_id,j.payload.viewer_id);assert.equal(post.plan_id,'normal_free_1d');
   assert.equal(slot.cell_id,post.id);assert.equal(slot.order_id,null);assert.equal(slot.hold_until,null);
   assert.equal(slot.owner_hash,null);assert.equal(slot.ip_hash,null);
   assert.equal(new Date(slot.cell_expires_at).getTime(),Math.floor(Number(post.expiry_ms)));
   const h=history.find(h=>h.cell_id===post.id);assert.ok(h);assert.equal(h.ip_hash,j.ip);assert.equal(h.viewer_id,j.payload.viewer_id);
  }
 }
 const winningX=new Set(results.flatMap((r,i)=>['created','reserved'].includes(r.status)?[jobs[i].x]:[]));
 for(const slot of slots)if(!winningX.has(slot.x))for(const k of ['cell_id','cell_expires_at','order_id','owner_hash','ip_hash','hold_until'])assert.equal(slot[k],null);
}
async function cleanup(c,m) {
 const jobs=m.scenarios.flatMap(s=>s.jobs), owners=jobs.map(j=>j.owner), viewers=jobs.map(j=>j.payload.viewer_id), keys=jobs.map(j=>j.key);
 await c.query('begin');
 try {
  const orders=(await c.query('select * from public.pending_cell_orders where owner_hash=any($1::text[]) for update',[owners])).rows;
  for(const o of orders){assert.ok(keys.includes(o.request_key));assert.equal(o.cell_payload.description,m.tag);assert.equal(o.status,'pending');assert.equal(o.stripe_session_id,null);}
  const cells=(await c.query('select * from public.cells where viewer_id=any($1::text[]) for update',[viewers])).rows;
  for(const p of cells){assert.equal(p.description,m.tag);assert.equal(p.plan_id,'normal_free_1d');}
  // Only IDs recovered from this run's cryptographically unique markers are touched.
  await c.query('update private.board_slots set order_id=null,owner_hash=null,ip_hash=null,hold_until=null where order_id=any($1::text[])',[orders.map(o=>o.id)]);
  await c.query('delete from public.cells where id::text=any($1::text[])',[cells.map(p=>p.id)]);
  await c.query('delete from public.pending_cell_orders where id::text=any($1::text[])',[orders.map(o=>o.id)]);
  assert.equal((await c.query('select 1 from public.free_cell_posts where viewer_id=any($1::text[])',[viewers])).rowCount,0);
  assert.equal((await c.query('select 1 from private.board_slots where owner_hash=any($1::text[]) or cell_id=any($2::text[]) or order_id=any($3::text[])',[owners,cells.map(p=>p.id),orders.map(o=>o.id)])).rowCount,0);
  await c.query('commit');
 } catch(e){await c.query('rollback');throw e;}
}
async function main() {
 const [mode,file,runId]=process.argv.slice(2);
 assert.ok(['--run','--cleanup','--diagnose','--network-check'].includes(mode));
 const cfg=await diagnostic.stage('configuration',()=>loadConfig(file));
 const {Client}=await diagnostic.stage('driver',()=>require('../node_modules/.cache/reservation-concurrency/node_modules/pg'));
 if(['--diagnose','--network-check'].includes(mode))await diagnostic.network(cfg);
 if(mode==='--network-check')return;
 const ssl=await diagnostic.stage('TLS-configuration',()=>tlsOptions(cfg,file));
 const password=await diagnostic.stage('credential-presence',()=>{
  const p=process.env.APPICEL_TEST_DB_PASSWORD;assert.ok(p);return p;
 });
 const connect=async()=>{
  const c=new Client({host:cfg.host,port:cfg.port,database:cfg.database,user:cfg.user,password,
   ssl,application_name:'appicel-test-concurrency',connectionTimeoutMillis:10000,
   statement_timeout:20000,query_timeout:25000,options:'-c timezone=UTC -c lock_timeout=15000'});
  let connectionStage='TCP';
  c.connection.once('connect',()=>{connectionStage='TLS';});
  c.connection.once('sslconnect',()=>{
   c.connection.stream.once('secureConnect',()=>{
    connectionStage='authentication';
    diagnostic.report({stage:'TLS',status:'PASS'});
   });
  });
  c.on('error',()=>{});
  try{await c.connect();diagnostic.report({stage:'authentication',status:'PASS'});return c;}
  catch(e){await c.end().catch(()=>{});const safe=new Error('connection-failed');safe.safeDiagnostic=diagnostic.safeFailure(connectionStage,e);throw safe;}
 };
 if(mode==='--diagnose'){
  const c=await connect();
  try{
   failureStage='DB-preconditions';
   await c.query('begin read only');
   await diagnostic.stage('DB-preconditions',async()=>{
    assert.equal((await c.query('select current_user r')).rows[0].r,'postgres');
    const r=(await c.query(`select (select count(*)::int from private.board_slots) slots,
     (select count(*)::int from public.cells) cells,(select count(*)::int from public.pending_cell_orders) orders,
     (select count(*)::int from public.free_cell_posts) history,
     (select count(*)::int from private.board_slots where cell_id is not null or cell_expires_at is not null or order_id is not null or owner_hash is not null or ip_hash is not null or hold_until is not null) used`)).rows[0];
    assert.deepEqual(r,{slots:1024,cells:0,orders:0,history:0,used:0});
   });
  }finally{await c.query('rollback').catch(()=>{});await c.end();}
  diagnostic.report({stage:'diagnosis',status:'PASS'});return;
 }
 failureStage='journal-preparation';
 const dir=path.join(ROOT,'.local-reservation-concurrency');fs.mkdirSync(dir,{recursive:true});
 const m=makeManifest(mode==='--cleanup'?runId:undefined), journal=path.join(dir,`${m.runId}.json`);
 // Journal contains no endpoint/password. Same explicit target is required for recovery.
 if(mode==='--cleanup')assert.deepEqual(JSON.parse(fs.readFileSync(journal,'utf8')),{runId:m.runId,projectRef:cfg.projectRef});
 const admin=await connect();let locked=false,prepared=false;
 try {
  failureStage='DB-preconditions';
  assert.equal((await admin.query('select current_user r')).rows[0].r,'postgres');
  locked=(await admin.query('select pg_try_advisory_lock(741280630002::bigint) ok')).rows[0].ok;assert.ok(locked,'Another test run is active');
  if(mode==='--cleanup'){await cleanup(admin,m);fs.unlinkSync(journal);console.log('CLEANUP PASS');return;}
  // Refuse existing data; never initialize or truncate it. Use a dedicated idle test project.
  const r=(await admin.query(`select (select count(*)::int from private.board_slots) slots,
   (select count(*)::int from public.cells) cells,(select count(*)::int from public.pending_cell_orders) orders,
   (select count(*)::int from public.free_cell_posts) history,
   (select count(*)::int from private.board_slots where cell_id is not null or cell_expires_at is not null or order_id is not null or owner_hash is not null or ip_hash is not null or hold_until is not null) used`)).rows[0];
  assert.deepEqual(r,{slots:1024,cells:0,orders:0,history:0,used:0});
  failureStage='journal-write';
  fs.writeFileSync(journal,JSON.stringify({runId:m.runId,projectRef:cfg.projectRef}),{flag:'wx'});prepared=true;
  console.log(`RUN ${m.runId}`);
  failureStage='concurrency-checks';
  for(const s of m.scenarios)await scenario(admin,connect,s);
 } finally {
  try{if(prepared){await diagnostic.stage('cleanup',()=>cleanup(admin,m));fs.unlinkSync(journal);console.log('CLEANUP PASS');}}
  finally{if(locked)await admin.query('select pg_advisory_unlock(741280630002::bigint)').catch(()=>{});await admin.end();}
 }
 console.log('PASS: multi-backend overlap, results, consistency and cleanup verified');
}
if(require.main===module)main().catch(e=>{console.error(JSON.stringify(e.safeDiagnostic||diagnostic.safeFailure(failureStage,e)));process.exitCode=1;});
module.exports={loadConfig,makeManifest,checkResults,overlap,scenario,verify,cleanup};

