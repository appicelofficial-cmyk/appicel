const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const load=require('./helpers/load-video-ts.cjs');
const {PGlite}=require('../node_modules/.cache/reservation-db-test/node_modules/@electric-sql/pglite');
const env={NODE_ENV:'production',VERCEL:'1',NEXT_PUBLIC_SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-service-key',SUPPORT_ADMIN_KEY:'fixture-admin-password'};
const cell='11111111-1111-4111-8111-111111111111',second='22222222-2222-4222-8222-222222222222',salt='a'.repeat(32);
const sql=name=>fs.readFileSync('supabase/migrations/20261213'+name,'utf8');

test('new deletion credentials use scrypt; old posts and pending checkouts remain usable',async()=>{
 const lib=load()('lib/delete-password.ts'),hash=await lib.hashDeletePassword('long-test-password',salt);
 assert.match(hash,/^scrypt-v1\$[a-f0-9]{64}$/);assert.equal(await lib.verifyDeletePassword('long-test-password',hash,salt),true);
 assert.equal(await lib.verifyDeletePassword('wrong',hash,salt),false);
 const legacy=crypto.createHash('sha256').update(salt+':1234').digest('hex');assert.equal(await lib.verifyDeletePassword('1234',legacy,salt),true);
 for(const [h,s] of [['bad',salt],[hash,'wrong'],[null,salt]])assert.equal(await lib.verifyDeletePassword('1234',h,s),false);
 assert.equal(lib.validNewDeletePassword('1234'),false);assert.equal(lib.validNewDeletePassword('x'.repeat(12)),true);assert.equal(lib.validNewDeletePassword('x'.repeat(129)),false);
});

function deletion(options={}){
 const calls=[],state={deleted:0,read:0};
 const legacy=crypto.createHash('sha256').update(salt+':1234').digest('hex');
 const admin={rpc:async(n,a)=>{calls.push({n,a});return options.gate||{data:{allowed:true,retry_after:0},error:null};},from:table=>{
  if(table==='cell_delete_passwords'){state.read++;return {select:()=>({eq:()=>({maybeSingle:async()=>({data:options.missing?null:{salt,password_hash:legacy},error:null})})})};}
  return {delete:()=>({eq:async()=>{state.deleted++;return {error:null};}})};
 }};
 const api=load({'./admission-store':{admissionPaused:async()=>false},'@supabase/supabase-js':{createClient:()=>admin}},{Request,Headers,process:{env:{...env,...options.env}}})('app/api/user-delete-cell/route.ts');
 const post=(body={cellId:cell,deletePassword:'wrong'},headers={})=>api.POST(new Request('https://app.invalid/api/user-delete-cell',{method:'POST',headers:{Origin:'https://app.invalid','x-vercel-forwarded-for':'203.0.113.1',...headers},body:typeof body==='string'?body:JSON.stringify(body)}));
 return {post,state,calls};
}
test('deletion fails closed before reading secrets on denied/malformed limiter and missing trusted IP',async()=>{
 for(const gate of [{data:{allowed:false,retry_after:900},error:null},{data:null,error:{message:'private secret'}},{data:{allowed:true},error:null}]){
  const h=deletion({gate}),r=await h.post();assert.ok([429,503].includes(r.status));assert.equal(h.state.read,0);assert.equal(h.state.deleted,0);assert.doesNotMatch(await r.text(),/private secret/);if(r.status===429)assert.equal(r.headers.get('retry-after'),'900');
 }
 const h=deletion();assert.equal((await h.post(undefined,{'x-vercel-forwarded-for':'','x-forwarded-for':'203.0.113.2'})).status,503);assert.equal(h.calls.length,0);
});
test('deletion rejects cross-origin, invalid types and chunked oversized input before DB work',async()=>{
 const h=deletion();assert.equal((await h.post(undefined,{Origin:'https://other.invalid'})).status,403);
 for(const body of [{cellId:cell,deletePassword:1},{cellId:'invalid',deletePassword:'test'},{cellId:cell,deletePassword:'a'.repeat(129)},null,[]])assert.equal((await h.post(body)).status,400);
 assert.equal((await h.post('x'.repeat(4097))).status,413);assert.equal(h.calls.length,0);
 const {boundedJson}=load()('lib/bounded-json.ts');let cancelled=false;
 const stream=new ReadableStream({start(c){c.enqueue(new Uint8Array(3000));c.enqueue(new Uint8Array(3000));},cancel(){cancelled=true;}});
 await assert.rejects(boundedJson(new Request('https://app.invalid',{method:'POST',body:stream,duplex:'half'})),e=>e.status===413);assert.equal(cancelled,true);
});
test('wrong and absent deletion credentials share a response; valid legacy credentials still delete',async()=>{
 const a=deletion(),b=deletion({missing:true}),r=await a.post(),missing=await b.post();assert.equal(r.status,401);assert.equal(await r.text(),await missing.text());
 assert.equal((await a.post({cellId:cell,deletePassword:'1234'})).status,200);assert.equal(a.state.deleted,1);assert.equal(a.calls[0].n,'consume_user_delete_attempt');assert.doesNotMatch(JSON.stringify(a.calls),/203\.0\.113|wrong|1234/);
});

test('deletion limits are atomic, independent per source and shared per cell across sources',async()=>{
 const db=new PGlite();try{
  await db.exec('create role anon;create role authenticated;create role service_role;create schema private;');await db.exec(sql('0001_user_delete_limits.sql'));await db.exec(sql('0001_user_delete_limits.sql'));
  const attempt=async(ip,id=cell)=>(await db.query('select public.consume_user_delete_attempt($1,$2) r',[ip.repeat(64),id])).rows[0].r;
  const first=await Promise.all(Array.from({length:8},()=>attempt('a')));assert.equal(first.filter(r=>r.allowed).length,5);assert.ok(first.filter(r=>!r.allowed).every(r=>r.retry_after>0&&r.retry_after<=900));
  for(let i=0;i<5;i++)assert.equal((await attempt('b')).allowed,true);
  assert.equal((await attempt('c')).allowed,false);assert.equal((await attempt('c',second)).allowed,true);
  await db.exec("update private.user_delete_attempts set attempted_at=clock_timestamp()-interval '16 minutes'");assert.equal((await attempt('a')).allowed,true);
  for(const role of ['anon','authenticated'])assert.equal((await db.query("select has_function_privilege($1,'public.consume_user_delete_attempt(text,uuid)','EXECUTE') r",[role])).rows[0].r,false);
 }finally{await db.close();}
});

test('PV repair preserves history, blocks direct writes and deduplicates by viewer/IP in UTC and JST',async()=>{
 const db=new PGlite();try{
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
  await db.exec(`create table public.cell_views(id uuid default gen_random_uuid(),cell_id uuid not null,viewer_id text,created_at timestamp without time zone default now());
   grant all on public.cell_views to anon,authenticated;alter table public.cell_views enable row level security;
   create policy legacy_read on public.cell_views for select using(true);create policy legacy_insert on public.cell_views for insert with check(true);
   insert into public.cells(id,expires_at) values('${cell}',(clock_timestamp() at time zone 'UTC')+interval '1 day');
   insert into public.cell_views(cell_id,viewer_id,created_at) values('${cell}','legacy',(clock_timestamp() at time zone 'UTC')-interval '2 hours');`);
  await db.exec(sql('0002_secure_cell_views_reconcile.sql'));await db.exec(sql('0002_secure_cell_views_reconcile.sql'));
  for(const zone of ['UTC','Asia/Tokyo']){
   await db.query("select set_config('TimeZone',$1,false)",[zone]);await db.exec("update public.cell_views set created_at=(clock_timestamp() at time zone 'UTC')-interval '2 hours';truncate private.cell_view_limits;");
   const view=async(v,ip)=>(await db.query('select public.record_cell_view($1,$2,$3) r',[cell,v,ip.repeat(64)])).rows[0].r;
   const viewer=crypto.randomUUID(),r=await Promise.all(Array.from({length:5},()=>view(viewer,'a')));assert.equal(r.filter(Boolean).length,1);
   assert.equal(await view(crypto.randomUUID(),'a'),false);assert.equal(await view(viewer,'b'),false);assert.equal(await view(crypto.randomUUID(),'b'),true);
   await db.exec('truncate private.cell_view_limits');assert.equal(await view(viewer,'c'),false); // legacy history also prevents replay
   await db.exec("update public.cells set expires_at=(clock_timestamp() at time zone 'UTC')-interval '1 second'");assert.equal(await view(crypto.randomUUID(),'d'),false);
   await db.exec("update public.cells set expires_at=(clock_timestamp() at time zone 'UTC')+interval '1 day'");
  }
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);try{await db.query('select * from public.cell_views');await assert.rejects(db.exec(`insert into public.cell_views(cell_id) values('${cell}')`),e=>e.code==='42501');await assert.rejects(db.exec('truncate public.cell_views'),e=>e.code==='42501');await assert.rejects(db.query('select public.record_cell_view($1,$2,$3)',[cell,crypto.randomUUID(),'a'.repeat(64)]),e=>e.code==='42501');}finally{await db.exec('reset role');}
  }
  assert.equal((await db.query("select count(*) n from public.cell_views where viewer_id='legacy'")).rows[0].n,1);
 }finally{await db.close();}
});

test('every uploaded image is decoded, oriented and stripped of EXIF before Storage',async()=>{
 const sharp=require('sharp');let uploaded;
 const admin={storage:{from:()=>({upload:async(p,b)=>{uploaded=b;return {error:null};},getPublicUrl:()=>({data:{publicUrl:'https://fixture.invalid/image'}})})}};
 const api=load({'./admission-store':{admissionPaused:async()=>false},'../../../lib/posting-rate-limit':{reservePostingAttempt:async()=>({ok:true,admin}),POSTING_UNAVAILABLE:'unavailable'}},{File,Request,process:{env:{NEXT_PUBLIC_SITE_URL:'https://app.invalid'}}})('app/api/upload-cell-image/route.ts');
 const input=await sharp({create:{width:8,height:4,channels:3,background:'red'}}).jpeg().withMetadata({orientation:6}).withExifMerge({IFD0:{Artist:'PRIVATE-FIXTURE'}}).toBuffer();
 const post=async bytes=>{const f=new FormData();f.set('file',new File([bytes],'photo.jpg',{type:'image/jpeg'}));return api.POST(new Request('https://app.invalid/api/upload-cell-image',{method:'POST',headers:{Origin:'https://app.invalid'},body:f}));};
 assert.equal((await post(input)).status,200);const meta=await sharp(uploaded).metadata();assert.equal(meta.exif,undefined);assert.equal(meta.xmp,undefined);assert.equal(meta.orientation,undefined);assert.equal(meta.width,4);assert.equal(meta.height,8);assert.notDeepEqual(input,uploaded);
 assert.equal((await post(Buffer.from('broken'))).status,400);
});

test('PV ingress ignores custom spoofable headers on Vercel and canonicalizes equivalent IP forms',async()=>{
 const calls=[],admin={rpc:async(n,a)=>{calls.push(a);return {data:true,error:null};}};
 const api=load({'./admission-store':{admissionPaused:async()=>false},'@supabase/supabase-js':{createClient:()=>admin}},{Request,process:{env:{...env,PV_TRUSTED_IP_HEADER:'x-spoofed'}}})('app/api/record-view/route.ts');
 for(const ip of ['203.0.113.1','::ffff:203.0.113.1','::ffff:cb00:7101']){
  assert.equal((await api.POST(new Request('https://app.invalid/api/record-view',{method:'POST',headers:{'x-vercel-forwarded-for':ip,'x-spoofed':crypto.randomUUID()},body:JSON.stringify({cellId:cell,viewerId:crypto.randomUUID()})}))).status,200);
 }
 assert.equal(new Set(calls.map(c=>c.p_ip_hash)).size,1);
 assert.doesNotMatch(JSON.stringify(calls),/203\.0\.113|unit-service|fixture-service/);
});

test('logout revokes the copied cookie on every management route while another session stays valid',async()=>{
 const revoked=new Set();let broken=false;
 const version=crypto.randomUUID(),state={enabled:true,version,recovery_remaining:10};
 const admin={rpc:async(n,a)=>{if(broken)return {data:null,error:{message:'private'}};return {data:n==='support_mfa_state'?state:n==='support_session_active'?!revoked.has(a.p_hash):n==='support_session_revoke'?(revoked.add(a.p_hash),true):null,error:null};}};
 const loader=load({'./admission-store':{admissionPaused:async()=>false},'@supabase/supabase-js':{createClient:()=>admin}},{Request,Headers,process:{env}}),auth=loader('lib/support-auth.ts'),api=loader('app/api/support/session/route.ts'),base='https://app.invalid';
 const cookie=()=>{const c=auth.supportCookie(new Request(base),false,{epoch:version,assurance:'mfa'});return c.name+'='+c.value;};
 const first=cookie(),other=cookie(),request=(path,method,session=first)=>new Request(base+'/api/'+path,{method,headers:{Origin:base,cookie:session},...(method==='GET'?{}:{body:'{}'})});
 assert.equal((await (await api.GET(request('support/session','GET'))).json()).authenticated,true);
 assert.equal((await api.DELETE(request('support/session','DELETE'))).status,200);
 assert.equal((await (await api.GET(request('support/session','GET'))).json()).authenticated,false);
 assert.equal(await auth.authorizedSupportSession(request('support/session','GET',other)),true);
 for(const route of ['support/search','support/case','support/desk','support/cells','support/monitor-setup','support/mfa','support/announcement','support/admission','admin-delete-cell'])assert.equal((await loader('app/api/'+route+'/route.ts').POST(request(route,'POST'))).status,401,route);
 assert.equal((await loader('app/api/support/mfa/route.ts').GET(request('support/mfa','GET'))).status,401);
 broken=true;assert.equal(await auth.authorizedSupportSession(request('support/session','GET',other)),false);
 const failed=await api.DELETE(request('support/session','DELETE',other));assert.equal(failed.status,503);assert.equal(failed.headers.get('set-cookie'),null);
});

test('session revocation and least privileges deny anonymous writes without changing public reads',async()=>{
 const db=new PGlite();try{
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));await db.exec('create schema private;create table public.comments(id integer);create table public.cell_views(id integer);create table public.image_upload_logs(id integer);grant all on all tables in schema public to anon,authenticated;');
  for(const suffix of ['0003_support_session_revocation.sql','0004_public_table_privileges.sql']){await db.exec(sql(suffix));await db.exec(sql(suffix));}
  const hash='a'.repeat(64),active=async()=> (await db.query('select public.support_session_active($1) r',[hash])).rows[0].r;
  assert.equal(await active(),true);await db.query('select public.support_session_revoke($1)',[hash]);assert.equal(await active(),false);await db.exec("update private.support_revoked_sessions set expires_at=clock_timestamp()-interval '1 second'");assert.equal(await active(),true);
  for(const role of ['anon','authenticated']){
   for(const table of ['cells','cell_views','cell_images','cell_links','comments','cell_delete_passwords','free_cell_posts','image_upload_logs','pending_cell_orders']){
    for(const privilege of ['INSERT','UPDATE','DELETE','TRUNCATE','TRIGGER','REFERENCES'])assert.equal((await db.query('select has_table_privilege($1,$2,$3) r',[role,'public.'+table,privilege])).rows[0].r,false,role+table+privilege);
    assert.equal((await db.query("select has_table_privilege($1,$2,'SELECT') r",[role,'public.'+table])).rows[0].r,['cells','cell_views','cell_images','cell_links','comments'].includes(table));
   }
   for(const name of ['support_session_active','support_session_revoke'])assert.equal((await db.query("select has_function_privilege($1,$2,'EXECUTE') r",[role,'public.'+name+'(text)'])).rows[0].r,false);
  }
 }finally{await db.close();}
});

test('the single SQL Editor bundle is atomic, repeatable and passes the read-only verification',async()=>{
 const db=new PGlite();try{
  await db.exec(fs.readFileSync('tests/fixtures/reservation-schema.sql','utf8'));
  await db.exec(`create schema private;create table public.cell_views(id uuid default gen_random_uuid(),cell_id uuid not null,viewer_id text,created_at timestamp without time zone default now());
   create table public.comments(id integer);create table public.image_upload_logs(id integer);
   create table private.support_mfa_state(singleton boolean,active_secret text);insert into private.support_mfa_state values(true,'fixture-secret');
   alter table private.support_mfa_state enable row level security;
   create function public.support_mfa_state() returns jsonb language sql as $$select '{}'::jsonb$$;`);
  const bundle=fs.readFileSync('supabase/SECURITY_HARDENING_APPLY.sql','utf8');
  await db.exec(bundle);await db.exec(bundle);
  const report=(await db.query(fs.readFileSync('supabase/SECURITY_HARDENING_VERIFY.sql','utf8'))).rows[0];
  for(const [key,value] of Object.entries(report))if(key!=='pv_rows')assert.equal(value,true,key);
  assert.equal(report.pv_rows,0);assert.equal((await db.query('select active_secret from private.support_mfa_state')).rows[0].active_secret,'fixture-secret');
 }finally{await db.close();}
});
