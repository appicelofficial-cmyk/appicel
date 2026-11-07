'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const {spawnSync}=require('node:child_process');
const support=path.resolve(__dirname,'../scripts/sandbox-support');const guard=require('../scripts/sandbox-support/sandbox-guard.cjs');
const jwt=(role,ref=guard.REF)=>['header',Buffer.from(JSON.stringify({ref,role})).toString('base64url'),'syntheticSignature'].join('.');
const candidate=()=>({NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt('anon'),SUPABASE_SERVICE_ROLE_KEY:jwt('service_role'),STRIPE_SECRET_KEY:'sk_test_SYNTHETIC123456789',STRIPE_WEBHOOK_SECRET:'',ADMIN_DELETE_KEY:'SYNTHETIC_ADMIN_12345'});
test('stdin validator rejects incorrect keys/projects/roles without exposing values',()=>{
 for(const patch of [{},{STRIPE_SECRET_KEY:'sk_live_SYNTHETIC123456789'},{NEXT_PUBLIC_SUPABASE_ANON_KEY:'sb_publishable_SYNTHETIC'},{SUPABASE_SERVICE_ROLE_KEY:'sb_secret_SYNTHETIC'},{NEXT_PUBLIC_SUPABASE_ANON_KEY:'SYNTHETIC_DB_PASSWORD'},{SUPABASE_SERVICE_ROLE_KEY:jwt('anon')},{NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt('anon','otherproject')},{EXTRA:'SYNTHETIC_EXTRA'}]){
  const input={...candidate(),...patch};const result=spawnSync(process.execPath,[path.join(support,'update-settings-validate.cjs')],{input:JSON.stringify(input),encoding:'utf8'});
  assert.equal(result.status,Object.keys(patch).length?1:0);assert.ok(!result.stdout.includes('SYNTHETIC'));assert.equal(result.stderr,'');
 }
});
test('Windows update is atomic, preserves other fields and ACL, and fails closed on invalid input or interruption',{skip:process.platform!=='win32'},t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'sandbox-update-test-'));t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
 for(const mode of ['valid','invalid','interrupted','storage-failure','not-ignored','tracked']){
  const repo=path.join(base,mode);fs.mkdirSync(repo);assert.equal(spawnSync('git',['init','--quiet',repo]).status,0);
  const dir=path.join(repo,'.local-stripe-sandbox');fs.mkdirSync(path.join(dir,'project'),{recursive:true});
  fs.writeFileSync(path.join(repo,'.gitignore'),mode==='not-ignored'?'':'.local-stripe-sandbox/\n');
  for(const name of ['sandbox-guard.cjs','update-settings-validate.cjs'])fs.copyFileSync(path.join(support,name),path.join(dir,'project',name));
  fs.copyFileSync(path.join(support,'update-keys.ps1'),path.join(dir,'update-keys.ps1'));
  fs.copyFileSync(path.join(support,'sandbox-metadata.ps1'),path.join(dir,'sandbox-metadata.ps1'));
  const original={...candidate(),NEXT_PUBLIC_SUPABASE_ANON_KEY:'old-invalid',SUPABASE_SERVICE_ROLE_KEY:'old-invalid',STRIPE_SECRET_KEY:'old-invalid'};
  const file=path.join(dir,'settings.json');fs.writeFileSync(file,JSON.stringify(original,null,2));const before=fs.readFileSync(file);
  if(mode==='tracked')assert.equal(spawnSync('git',['-C',repo,'add','--force','.local-stripe-sandbox/settings.json']).status,0);
  const input=candidate();if(mode==='invalid')input.STRIPE_SECRET_KEY='sk_live_SYNTHETIC123456789';
  const quote=s=>"'"+s.replaceAll("'","''")+"'";
  const wrapper=`$ErrorActionPreference='Stop'
$dir=${quote(dir)}
$file=Join-Path $dir 'settings.json'
$identity=[Security.Principal.WindowsIdentity]::GetCurrent().User
foreach($target in @($dir,$file)) {
 $acl=Get-Acl -LiteralPath $target
 $acl.SetAccessRuleProtection($true,$false)
 foreach($r in @($acl.Access)){[void]$acl.RemoveAccessRuleSpecific($r)}
 if($target -eq $dir){$rule=[Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')}
 else {$rule=[Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','Allow')}
 $acl.AddAccessRule($rule);Set-Acl -LiteralPath $target -AclObject $acl
}
$aclBefore=(Get-Acl -LiteralPath $file).Sddl
$global:entries=@(${[input.NEXT_PUBLIC_SUPABASE_ANON_KEY,input.SUPABASE_SERVICE_ROLE_KEY,input.STRIPE_SECRET_KEY].map(quote).join(',')})
$global:index=0
function global:Read-Host {param($Prompt,[switch]$AsSecureString)
 if(-not $AsSecureString){throw 'hidden-input-required'}
 ${mode==='interrupted'?"if($global:index -eq 1){throw 'synthetic-interruption'}":''}
 $entry=$global:entries[$global:index];$global:index++
 ConvertTo-SecureString $entry -AsPlainText -Force
}
${mode==='storage-failure'?"function global:Set-Acl {throw 'synthetic-storage-failure'}":''}
& (Join-Path $dir 'update-keys.ps1')
if(-not $?){exit 1}
if((Get-Acl -LiteralPath $file).Sddl -cne $aclBefore){throw 'acl-changed'}
if($global:index -ne 3){throw 'input-count'}
`;
  const wrapperPath=path.join(repo,'offline-test.ps1');fs.writeFileSync(wrapperPath,wrapper);
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',wrapperPath],{encoding:'utf8'});
  assert.equal(result.status,mode==='valid'?0:1,`${mode}: ${result.stdout} ${result.stderr}`);
  assert.ok(!result.stdout.includes('SYNTHETIC'));assert.equal(result.stderr,'');
  if(mode==='valid')assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),input);else assert.deepEqual(fs.readFileSync(file),before,mode);
  assert.ok(!fs.readdirSync(dir).some(n=>n.startsWith('.settings-update-')),mode);
 }
});
