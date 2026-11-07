'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const {spawnSync}=require('node:child_process');
const support=path.resolve(__dirname,'../scripts/sandbox-support');
const quote=s=>"'"+s.replaceAll("'","''")+"'";
test('metadata guard distinguishes cloud tags, redirects, offline flags, and restricted ACLs without reading file data',{skip:process.platform!=='win32'},t=>{
 const base=fs.mkdtempSync(path.join(os.tmpdir(),'sandbox-metadata-test-'));
 t.after(()=>{const resolved=path.resolve(base);assert.equal(path.dirname(resolved),path.resolve(os.tmpdir()));assert.ok(path.basename(resolved).startsWith('sandbox-metadata-test-'));fs.rmSync(resolved,{recursive:true,force:true});});
 const script=`$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. ${quote(path.join(support,'sandbox-metadata.ps1'))}
function Require($Condition) {if(-not $Condition){throw 'synthetic-test-failed'}}
Require ((Get-SandboxPointClass 0 0) -eq 'regular')
foreach($variant in 0..15){Require ((Get-SandboxPointClass 0x400 ([uint32]2415919130 + $variant * 4096)) -eq 'cloud-placeholder')}
foreach($tag in @([uint32]2684354572,[uint32]2684354563)){Require ((Get-SandboxPointClass 0x400 $tag) -eq 'path-redirecting-link')}
Require ((Get-SandboxPointClass 0x400 123) -eq 'unsupported-reparse-point')
$m=[pscustomobject]@{PointClass='cloud-placeholder';Directory=$false;Offline=$false;RecallOnOpen=$false;RecallOnDataAccess=$false;RestrictedAcl=$true;ReadOnly=$false;OwnerClass='other'}
Require ($null -eq (Get-SandboxMetadataFailure $m $false))
foreach($flag in @('Offline','RecallOnOpen','RecallOnDataAccess')){
 $m.$flag=$true;Require ((Get-SandboxMetadataFailure $m $false) -eq 'local-availability-required');$m.$flag=$false
}
$m.RestrictedAcl=$false;Require ((Get-SandboxMetadataFailure $m $false) -eq 'restricted-acl-required');$m.RestrictedAcl=$true
foreach($kind in @('path-redirecting-link','unsupported-reparse-point')){
 $m.PointClass=$kind;Require ((Get-SandboxMetadataFailure $m $false) -eq $kind)
}
$m.PointClass='regular';$m.ReadOnly=$true;Require ((Get-SandboxMetadataFailure $m $false) -eq 'writable-file-required')
$m.Directory=$true;Require ($null -eq (Get-SandboxMetadataFailure $m $true))
$root=${quote(base)}
$file=Join-Path $root 'settings.json'
[IO.File]::WriteAllText($file,'not-json-synthetic-data')
# A metadata handle can inspect this object while data-reading handles are denied.
$locked=[IO.File]::Open($file,[IO.FileMode]::Open,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
try {$actual=Get-SandboxMetadata $file;Require ($actual.PointClass -eq 'regular');Require (-not $actual.Directory)}finally{$locked.Dispose()}
$target=Join-Path $root 'target';[void][IO.Directory]::CreateDirectory($target)
$link=Join-Path $root 'junction'
[void](New-Item -ItemType Junction -Path $link -Target $target)
$actual=Get-SandboxMetadata $link;Require ($actual.PointClass -eq 'path-redirecting-link')
Write-Output 'PASS: metadata-only classification and guard regression checks'
`;
 const scriptPath=path.join(base,'test.ps1');fs.writeFileSync(scriptPath,script);
 const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',scriptPath],{encoding:'utf8'});
 assert.equal(result.status,0,`${result.stdout} ${result.stderr}`);assert.equal(result.stderr,'');assert.match(result.stdout,/PASS: metadata-only/);
 const linkResult=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.join(support,'diagnose-metadata.ps1'),'-SandboxRoot',path.join(base,'junction')],{encoding:'utf8'});
 assert.equal(linkResult.status,1);assert.match(linkResult.stdout,/parent-link-not-followed/);assert.equal(linkResult.stderr,'');
});
