const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const g=require('../scripts/sandbox-support/sandbox-guard.cjs');
const os=require('node:os');const {spawnSync}=require('node:child_process');
const jwt=(ref,role)=>['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({ref,role})).toString('base64url'),'fakeSignature'].join('.');
const settings=()=>({NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt(g.REF,'anon'),SUPABASE_SERVICE_ROLE_KEY:jwt(g.REF,'service_role'),STRIPE_SECRET_KEY:'sk_test_synthetic12345678',STRIPE_WEBHOOK_SECRET:'whsec_synthetic12345678',ADMIN_DELETE_KEY:''});
test('only test settings; inherited live settings, injection and IP headers discarded',()=>{
 const s=settings();const e=g.appEnvironment(s,{STRIPE_SECRET_KEY:'sk_live_SENTINEL',NEXT_PUBLIC_SUPABASE_URL:'https://production.invalid',NODE_OPTIONS:'--require=malicious',VERCEL:'1',POSTING_TRUSTED_IP_HEADER:'x-forwarded-for',PATH:'safe'});
 assert.equal(e.STRIPE_SECRET_KEY,s.STRIPE_SECRET_KEY);assert.equal(e.NEXT_PUBLIC_SUPABASE_URL,g.URL);assert.equal(e.NODE_OPTIONS,undefined);assert.equal(e.VERCEL,undefined);assert.equal(e.POSTING_TRUSTED_IP_HEADER,undefined);g.validateEnvironment(e);
 for(const patch of [{STRIPE_SECRET_KEY:'sk_live_SENTINEL'},{STRIPE_SECRET_KEY:'rk_test_SENTINEL'},{SUPABASE_SERVICE_ROLE_KEY:jwt('otherproject','service_role')},{NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt(g.REF,'service_role')},{STRIPE_WEBHOOK_SECRET:''}])assert.throws(()=>g.validateSettings({...s,...patch}));
 g.validateSettings({...s,STRIPE_WEBHOOK_SECRET:''},false);
 assert.throws(()=>g.validateEnvironment({...e,STRIPE_SECRET_KEY:'sk_live_SENTINEL'}),err=>!err.message.includes('SENTINEL'));
 assert.throws(()=>g.validateEnvironment({...e,NEXT_PUBLIC_SUPABASE_URL:'https://production.invalid'}));
});
test('fresh snapshot integrity and dummy configured startup are independent of saved secrets',t=>{
 const root=path.resolve(__dirname,'..');
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'appicel-snapshot-test-'));
 t.after(()=>{
  assert.equal(path.dirname(path.resolve(temporary)),path.resolve(os.tmpdir()));
  assert.ok(path.basename(temporary).startsWith('appicel-snapshot-test-'));
  fs.rmSync(temporary,{recursive:true,force:true});
 });
 const target=path.join(temporary,'.local-stripe-sandbox'),copy=path.join(target,'project');
 require('../scripts/prepare-stripe-sandbox.cjs').prepare({sourceRoot:root,target});
 const m=JSON.parse(fs.readFileSync(path.join(copy,'../source-manifest.json'),'utf8'));
 for(const e of m.files){assert.ok(!e.file.split('/').some(n=>n==='.env'||n.startsWith('.env.')));if(['package.json','next.config.ts'].includes(e.file))continue;
  let data=fs.readFileSync(path.join(copy,e.file));
  if(e.file==='app/globals.css')data=Buffer.from(require('../scripts/sandbox-support/sandbox-tailwind.cjs').withoutSandboxSources(data.toString('utf8')));
  const digest=crypto.createHash('sha256').update(data).digest('hex');assert.equal(digest,e.sha256,e.file);
 }
 for(const route of ['create-checkout-session','stripe-webhook','board-availability','checkout-owner','checkout-status','create-comment','record-view','admin-delete-cell','upload-cell-image'])assert.ok(fs.existsSync(path.join(copy,'app/api',route,'route.ts')));
 assert.ok(!fs.readdirSync(copy).some(n=>n==='.env'||n.startsWith('.env.')));
 const template=JSON.parse(fs.readFileSync(path.join(copy,'../settings.template.json'),'utf8'));assert.deepEqual(Object.keys(template),g.FIELDS);assert.ok(Object.values(template).every(v=>v===''));
 assert.equal(fs.existsSync(path.join(copy,'../settings.json')),false);
 const dummy=settings(),settingsFile=path.join(target,'settings.json');
 fs.writeFileSync(settingsFile,JSON.stringify(dummy));
 const check=spawnSync(process.execPath,[path.join(copy,'sandbox.cjs'),'check'],{encoding:'utf8',env:g.osEnvironment(process.env)});
 assert.equal(check.status,0);assert.match(check.stdout,/PASS: test-only configuration/);
 for(const value of Object.values(dummy).filter(Boolean))assert.ok(!(check.stdout+check.stderr).includes(value));
 assert.throws(()=>require('../scripts/prepare-stripe-sandbox.cjs').prepare({sourceRoot:root,target}),/Existing sandbox preserved/);
 assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile,'utf8')),dummy);
});
