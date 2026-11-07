'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const {diagnose}=require('../scripts/sandbox-support/sandbox-diagnose.cjs');
const guard=require('../scripts/sandbox-support/sandbox-guard.cjs');
const jwt=(role,ref=guard.REF)=>['header',Buffer.from(JSON.stringify({ref,role,secret:'NEVER_PRINT_SENTINEL'})).toString('base64url'),'signature'].join('.');
function fixture(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'sandbox-diagnose-'));const root=path.join(dir,'project');fs.mkdirSync(root);t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return {root,file:path.join(dir,'settings.json')};}
const valid=()=>({NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt('anon'),SUPABASE_SERVICE_ROLE_KEY:jwt('service_role'),STRIPE_SECRET_KEY:'sk_test_NEVER_PRINT_SENTINEL',STRIPE_WEBHOOK_SECRET:'',ADMIN_DELETE_KEY:''});
test('offline diagnostics are read-only, suppress all input values, and permit empty pre-listener webhook',t=>{
 const {root,file}=fixture(t);const s=valid();s.STRIPE_SECRET_KEY='sk_test_123456789012';fs.writeFileSync(file,JSON.stringify(s));
 const before=fs.readFileSync(file);const lines=[];diagnose(root,{source:{},write:line=>lines.push(line)});
 assert.ok(lines.includes('PASS: configuration-guard'));assert.ok(lines.some(l=>l.startsWith('FAIL: cli-discovery')));
 assert.ok(lines.includes('PASS: cli-launch / offline-policy-no-process-started'));
 assert.deepEqual(fs.readFileSync(file),before);assert.ok(!lines.join('\n').includes('SENTINEL'));
});
test('format, project and role failures use only fixed field names and reasons',t=>{
 const {root,file}=fixture(t);const s=valid();s.NEXT_PUBLIC_SUPABASE_ANON_KEY=jwt('anon','NEVER_PRINT_SENTINEL');s.SUPABASE_SERVICE_ROLE_KEY=jwt('anon');s.untrustedSecretName='NEVER_PRINT_SENTINEL';
 fs.writeFileSync(file,JSON.stringify(s));const lines=[];assert.equal(diagnose(root,{source:{},write:l=>lines.push(l)}),false);
 const out=lines.join('\n');assert.ok(out.includes('NEXT_PUBLIC_SUPABASE_ANON_KEY / isolated-project-required'));
 assert.ok(out.includes('SUPABASE_SERVICE_ROLE_KEY / assigned-role-required'));assert.ok(out.includes('STRIPE_SECRET_KEY / test-secret-format-required'));
 for(const secret of ['SENTINEL','untrustedSecretName',...Object.values(s).filter(Boolean)])assert.ok(!out.includes(secret));
});
test('malformed JSON and env filenames fail safely without reading env contents',t=>{
 const {root,file}=fixture(t);fs.writeFileSync(file,'NEVER_PRINT_SENTINEL');fs.mkdirSync(path.join(root,'.env.local'));
 const lines=[];diagnose(root,{source:{},write:l=>lines.push(l)});assert.ok(lines.includes('FAIL: settings-json / invalid-json'));
 assert.ok(lines.includes('FAIL: environment-files / env-files-must-be-absent'));assert.ok(!lines.join('\n').includes('SENTINEL'));
});
test('existing guards continue to reject live keys, foreign projects and wrong roles',()=>{
 const s=valid();s.STRIPE_SECRET_KEY='sk_test_123456789012';guard.validateSettings(s,false);
 for(const patch of [{STRIPE_SECRET_KEY:'sk_live_123456789012'},{NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt('anon','foreign')},{SUPABASE_SERVICE_ROLE_KEY:jwt('anon')}])assert.throws(()=>guard.validateSettings({...s,...patch},false));
});
