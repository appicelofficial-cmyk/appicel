const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {loadConfig,makeManifest,checkResults,overlap,verify,cleanup}=require('../scripts/reservation-concurrency.cjs');
const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
test('explicit direct test target only; reject aliases, extra secrets, missing approval',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'appicel-allowlist-'));const file=path.join(dir,'config.json');
 const ref='abcdefghijklmnopqrst',host=`db.${ref}.supabase.co`;
 const valid={projectName:'appicel-test',projectRef:ref,host,port:5432,database:'postgres',user:'postgres',allowedTarget:`appicel-test:${ref}:${host}:5432/postgres`};
 try{
  fs.writeFileSync(file,JSON.stringify(valid));assert.deepEqual(loadConfig(file),valid);
  for(const patch of [{projectName:'production'},{host:'localhost'},{host:'pooler.supabase.com'},{port:6543},{allowedTarget:''},{password:'must-not-be-in-config'},{connectionString:'postgres://invalid'}]){
   fs.writeFileSync(file,JSON.stringify({...valid,...patch}));assert.throws(()=>loadConfig(file));
  }
 }finally{fs.rmSync(dir,{recursive:true});}
});
test('disjoint scenarios, shared owner/IP only where intended; strict result checking',()=>{
 const m=makeManifest();const used=new Set();
 for(const s of m.scenarios){
  for(const x of new Set(s.jobs.map(j=>j.x))){assert.ok(!used.has(x));used.add(x);}
  if(s.name==='owner-limit')assert.equal(new Set(s.jobs.map(j=>j.owner)).size,1);
  if(s.name==='ip-limit'){assert.equal(s.jobs.length,7);assert.equal(new Set(s.jobs.map(j=>j.ip)).size,1);assert.equal(new Set(s.jobs.map(j=>j.owner)).size,7);}
  assert.throws(()=>checkResults(s,s.jobs.map(()=>({status:'reserved',order:{id:'unexpected'}}))));
 }
});
test('overlap evidence requires every worker active and blocked through the gate',async()=>{
 let queries=0;
 const c={query:async(q,args)=>{
  assert.deepEqual(args,[[101,102],100]);queries++;
  return {rows:[101,102].map(pid=>({pid,xact_start:'2026-10-30 00:00:00+00',state:'active',wait_event_type:'Lock',gated:queries>1}))};
 }};
 assert.equal((await overlap(c,[101,102],100)).length,2);assert.equal(queries,2);
});
test('offline SQL verification and targeted cleanup, NOT a concurrency test',async()=>{
 const db=new PGlite();
 // Adapter matches node-postgres's rowCount shape without a server connection.
 const c={query:async(q,args)=>{const r=await db.query(q,args);return {...r,rowCount:r.affectedRows??r.rows.length};}};
 try{
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
  await db.exec(fs.readFileSync('supabase/migrations/202610300002_cell_reservations.sql','utf8'));
  const m=makeManifest();
  for(const s of m.scenarios){
   const results=[];
   // Deliberately sequential: tests verifier SQL, never claims cross-session evidence.
   for(const j of s.jobs){
    await db.exec('begin; set local role service_role;');
    const q=j.kind==='free'?'select public.save_free_cell($1,$2,null,null) r':'select public.reserve_checkout_cell($1,$2,$3,$4,$5,null,null) r';
    const args=j.kind==='free'?[j.payload,j.ip]:[j.payload,j.owner,j.ip,j.key,'https://example.invalid'];
    results.push((await db.query(q,args)).rows[0].r);await db.exec('commit');
   }
   checkResults(s,results);await verify(c,s,results);
   const corrupted=results.map(r=>({...r}));corrupted[0]={status:'reserved',order:{id:'missing'}};
   await assert.rejects(verify(c,s,corrupted));
  }
  await db.exec("insert into public.cells(x,y,title,expires_at) values(31,31,'unrelated',(clock_timestamp() at time zone 'UTC')+interval '1 day')");
  await cleanup(c,m);
  assert.equal((await db.query('select count(*)::int n from public.cells')).rows[0].n,1);
  assert.equal((await db.query('select title from public.cells')).rows[0].title,'unrelated');
  assert.equal((await db.query('select count(*)::int n from public.pending_cell_orders')).rows[0].n,0);
  assert.equal((await db.query('select count(*)::int n from public.free_cell_posts')).rows[0].n,0);
  await cleanup(c,m); // idempotent recovery
 }finally{await db.close();}
});
