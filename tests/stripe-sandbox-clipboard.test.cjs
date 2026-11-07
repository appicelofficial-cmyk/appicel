'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const {spawnSync}=require('node:child_process');
const support=path.resolve(__dirname,'../scripts/sandbox-support');const guard=require('../scripts/sandbox-support/sandbox-guard.cjs');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const jwt=(role,ref=guard.REF)=>['header',Buffer.from(JSON.stringify({ref,role,marker:'SECRET_SENTINEL'})).toString('base64url'),'signature'].join('.');
const valid=()=>({NEXT_PUBLIC_SUPABASE_ANON_KEY:jwt('anon'),SUPABASE_SERVICE_ROLE_KEY:jwt('service_role'),STRIPE_SECRET_KEY:'sk_test_SYNTHETIC123456789',STRIPE_WEBHOOK_SECRET:'',ADMIN_DELETE_KEY:'SECRET_SENTINEL_ADMIN_12345'});
function fixture(t){const base=fs.mkdtempSync(path.join(os.tmpdir(),'sandbox-clipboard-test-'));t.after(()=>{const resolved=path.resolve(base);assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('sandbox-clipboard-test-'));fs.rmSync(resolved,{recursive:true,force:true});});return base;}
function ps(file){return spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],{encoding:'utf8'});}
test('field validator exposes only length and fixed validation results',()=>{
 for(const [field,value,expected] of [
  ['NEXT_PUBLIC_SUPABASE_ANON_KEY',jwt('anon'),{format:'PASS',project:'PASS',role:'PASS',valid:true}],
  ['NEXT_PUBLIC_SUPABASE_ANON_KEY',jwt('anon','other'),{format:'PASS',project:'FAIL',role:'PASS',valid:false}],
  ['SUPABASE_SERVICE_ROLE_KEY',jwt('anon'),{format:'PASS',project:'PASS',role:'FAIL',valid:false}],
  ['SUPABASE_SERVICE_ROLE_KEY','sb_secret_SECRET_SENTINEL',{format:'FAIL',project:'BLOCKED',role:'BLOCKED',valid:false}],
  ['STRIPE_SECRET_KEY','sk_live_SECRET_SENTINEL',{format:'FAIL',project:'NOT_CHECKED_OFFLINE',role:'NOT_APPLICABLE',valid:false}],
  ['STRIPE_SECRET_KEY',valid().STRIPE_SECRET_KEY,{format:'PASS',project:'NOT_CHECKED_OFFLINE',role:'NOT_APPLICABLE',valid:true}]
 ]){
  const result=spawnSync(process.execPath,[path.join(support,'update-settings-validate.cjs'),'--field',field],{input:JSON.stringify({value}),encoding:'utf8'});
  assert.equal(result.status,0);assert.deepEqual(JSON.parse(result.stdout),{length:value.length,...expected});assert.equal(result.stderr,'');assert.ok(!result.stdout.includes('SECRET_SENTINEL'));
 }
});
test('clipboard comparison and clearing share a lock and preserve changed contents (fake backend only)',{skip:process.platform!=='win32'},t=>{
 const base=fixture(t);const file=path.join(base,'backend-test.ps1');
 const definition=fs.readFileSync(path.join(support,'sandbox-clipboard.ps1'),'utf8').replace(/\r\n/g,'\n').split("Add-Type -TypeDefinition @'\n")[1].split("\n'@")[0];
 fs.writeFileSync(file,`$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
${definition}
public sealed class FakeBackend:SandboxClipboard.IBackend {
 public string Text="first";public bool Locked;public bool FailRead;public int Cleared;
 public void Open(){if(Locked)throw new Exception();Locked=true;}
 public void Close(){if(!Locked)throw new Exception();Locked=false;}
 public string ReadText(){if(!Locked||FailRead)throw new Exception();return Text;}
 public void Clear(){if(!Locked)throw new Exception();Cleared++;Text=null;}
}
'@
$backend=[FakeBackend]::new();$access=[SandboxClipboard.Access]::new($backend)
$snapshot=$access.Read();if($backend.Locked){throw 'lock-not-released'}
$backend.Text='changed';if($access.ClearIfSame($snapshot) -or $backend.Cleared -ne 0 -or $backend.Text -cne 'changed'){throw 'changed-clipboard-lost'}
$backend.Text=$snapshot;if(-not $access.ClearIfSame($snapshot) -or $backend.Cleared -ne 1 -or $backend.Locked){throw 'clear-failed'}
$backend.FailRead=$true;try{$null=$access.Read();throw 'expected-failure'}catch{if($backend.Locked){throw 'lock-leaked'}}
Write-Output 'PASS: fake clipboard lock and conditional clearing'
`);
 const result=ps(file);assert.equal(result.status,0,`${result.stdout} ${result.stderr}`);assert.equal(result.stderr,'');
});
test('clipboard mode retries per key, waits for Enter, preserves original on interruption/failure, and keeps ACL/other settings',{skip:process.platform!=='win32'},t=>{
 const base=fixture(t);
 for(const mode of ['success','interrupted','clear-failure','retained-setting-invalid']){
  const repo=path.join(base,mode);fs.mkdirSync(repo);assert.equal(spawnSync('git',['init','--quiet',repo]).status,0);
  fs.writeFileSync(path.join(repo,'.gitignore'),'.local-stripe-sandbox/\n');const dir=path.join(repo,'.local-stripe-sandbox');fs.mkdirSync(path.join(dir,'project'),{recursive:true});
  for(const name of ['update-keys.ps1','sandbox-metadata.ps1','sandbox-clipboard.ps1'])fs.copyFileSync(path.join(support,name),path.join(dir,name));
  for(const name of ['sandbox-guard.cjs','update-settings-validate.cjs'])fs.copyFileSync(path.join(support,name),path.join(dir,'project',name));
  const input=valid();const original={...input,NEXT_PUBLIC_SUPABASE_ANON_KEY:'old',SUPABASE_SERVICE_ROLE_KEY:'old',STRIPE_SECRET_KEY:'old'};
  if(mode==='retained-setting-invalid')original.ADMIN_DELETE_KEY='short';
  const settings=path.join(dir,'settings.json');fs.writeFileSync(settings,JSON.stringify(original));const before=fs.readFileSync(settings);
  const attempts=['SECRET_SENTINEL_DB_PASSWORD',jwt('anon','other'),jwt('service_role'),input.NEXT_PUBLIC_SUPABASE_ANON_KEY,'sb_secret_SECRET_SENTINEL',input.SUPABASE_SERVICE_ROLE_KEY,'sk_live_SECRET_SENTINEL',input.STRIPE_SECRET_KEY];
  const wrapper=path.join(repo,'test.ps1');fs.writeFileSync(wrapper,`$ErrorActionPreference='Stop'
$dir=${quote(dir)};$file=Join-Path $dir 'settings.json';$global:before=[IO.File]::ReadAllText($file)
$identity=[Security.Principal.WindowsIdentity]::GetCurrent().User
foreach($target in @($dir,$file)){
 $acl=Get-Acl -LiteralPath $target;$acl.SetAccessRuleProtection($true,$false)
 foreach($rule in @($acl.Access)){[void]$acl.RemoveAccessRuleSpecific($rule)}
 if($target -eq $dir){$rule=[Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','ContainerInherit,ObjectInherit','None','Allow')}
 else{$rule=[Security.AccessControl.FileSystemAccessRule]::new($identity,'FullControl','Allow')}
 $acl.AddAccessRule($rule);Set-Acl -LiteralPath $target -AclObject $acl
}
$aclBefore=(Get-Acl -LiteralPath $file).Sddl
# Fake Native replaces the backend before helper loading. No OS clipboard call exists here.
Add-Type -TypeDefinition @'
using System;
namespace SandboxClipboard {public static class Native {
 public static string Text;public static bool Armed;public static int Reads;public static int Clears;public static int Preserved;public static bool FailClear;
 public static string Read(){if(!Armed)throw new Exception("not-confirmed");Armed=false;Reads++;var result=Text;if(Reads==2)Text="unrelated-new-clipboard";return result;}
 public static bool ClearIfSame(string expected){if(FailClear)throw new Exception("synthetic-clear-failure");if(!String.Equals(expected,Text,StringComparison.Ordinal)){Preserved++;return false;}Text=null;Clears++;return true;}
}}
'@
[SandboxClipboard.Native]::FailClear=$${mode==='clear-failure'?'true':'false'}
$global:attempts=@(${attempts.map(quote).join(',')});$global:gateCalls=0
function global:Read-Host {param($Prompt,[switch]$AsSecureString)
 if(-not $AsSecureString){throw 'visible-prompt-rejected'}
 if([IO.File]::ReadAllText($file) -cne $global:before){throw 'saved-before-all-fields'}
 $global:gateCalls++
 if($global:gateCalls -eq 1){return (ConvertTo-SecureString 'accidental-input' -AsPlainText -Force)}
 if([SandboxClipboard.Native]::Reads -eq 0 -and $global:gateCalls -ne 2){throw 'unexpected-gate'}
 ${mode==='interrupted'?"if([SandboxClipboard.Native]::Reads -eq 4){throw 'synthetic-interruption'}":''}
 [SandboxClipboard.Native]::Text=$global:attempts[[SandboxClipboard.Native]::Reads]
 [SandboxClipboard.Native]::Armed=$true
 return [Security.SecureString]::new()
}
& (Join-Path $dir 'update-keys.ps1') -Clipboard
if(-not $?){exit 1}
if([SandboxClipboard.Native]::Reads -ne 8 -or [SandboxClipboard.Native]::Clears -ne 7 -or [SandboxClipboard.Native]::Preserved -ne 1){throw 'clipboard-event-count'}
if((Get-Acl -LiteralPath $file).Sddl -cne $aclBefore){throw 'acl-changed'}
`);
  const result=ps(wrapper);assert.equal(result.status,mode==='success'?0:1,`${mode}: ${result.stdout} ${result.stderr}`);assert.equal(result.stderr,'');
  for(const secret of [...attempts,'SECRET_SENTINEL',Buffer.from(JSON.stringify({ref:guard.REF,role:'anon',marker:'SECRET_SENTINEL'})).toString('base64url')])assert.ok(!result.stdout.includes(secret));
  if(mode==='success'){
   assert.deepEqual(JSON.parse(fs.readFileSync(settings,'utf8')),input);
   assert.match(result.stdout,/project=FAIL; role=PASS/);assert.match(result.stdout,/project=PASS; role=FAIL/);assert.match(result.stdout,/Enter only; clipboard was not read/);
  }else assert.deepEqual(fs.readFileSync(settings),before);
  assert.ok(!fs.readdirSync(dir).some(n=>n.startsWith('.settings-update-')));
 }
});
