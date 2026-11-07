const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');
const {spawnSync}=require('node:child_process');
const {decodeInput}=require('../scripts/sandbox-support/inspect-checkout-sessions.cjs');
const tool=path.resolve('scripts/sandbox-support/inspect-checkout-sessions.cjs');
const input={key:'sk_test_synthetic12345678',ids:Array.from({length:7},(_,i)=>'cs_test_'+'a'.repeat(57)+i)};
const json=JSON.stringify(input);
test('UTF-8 and a single legacy BOM decode without exposing values; UTF-16 and invalid UTF-8 fail',()=>{
 for(const bytes of [Buffer.from(json),Buffer.concat([Buffer.from([239,187,191]),Buffer.from(json)])]){
  const stages=[];assert.deepEqual(decodeInput(bytes,(name,ok)=>stages.push([name,ok])),input);
  assert.ok(stages.some(([name,ok])=>name==='key_format'&&ok));
 }
 for(const bytes of [Buffer.from(json,'utf16le'),Buffer.from([255,254,1]),Buffer.from('{')])assert.throws(()=>decodeInput(bytes),/invalid_input/);
});
test('JSON shape, array type, key format and byte-size remain strict',()=>{
 const cases=[['json_structure',[]],['json_structure',{...input,extra:'PRIVATE_SENTINEL'}],
  ['ids_array',{...input,ids:{0:input.ids[0]}}],['ids_count',{...input,ids:input.ids.slice(1)}],
  ['ids_unique',{...input,ids:Array(7).fill(input.ids[0])}],
  ['ids_format',{...input,ids:[...input.ids.slice(1),'cs_live_private']}],
  ['key_format',{...input,key:'sk_live_PRIVATE_SENTINEL'}],['key_format',{...input,key:12}]];
 for(const [stage,value] of cases){const stages=[];assert.throws(()=>decodeInput(Buffer.from(JSON.stringify(value)),(name,ok)=>stages.push([name,ok])),/invalid_input/);
  assert.deepEqual(stages.at(-1),[stage,false]);assert.doesNotMatch(JSON.stringify(stages),/PRIVATE_SENTINEL|sk_live_/);}
 assert.deepEqual(decodeInput(Buffer.from(json+' '.repeat(16384-Buffer.byteLength(json)))),input);
 const stages=[];assert.throws(()=>decodeInput(Buffer.from(json+' '.repeat(16385-Buffer.byteLength(json))),(name,ok)=>stages.push([name,ok])),/invalid_input/);
 assert.deepEqual(stages,[['stdin_size',false]]);
});
test('diagnostic entry point validates only; prints stage names and PASS/FAIL, including size rejection',()=>{
 for(const value of [Buffer.from(json),Buffer.concat([Buffer.from([239,187,191]),Buffer.from(json)]),Buffer.alloc(16385,32)]){
  const r=spawnSync(process.execPath,[tool,'--diagnose'],{input:value,encoding:'utf8'});
  assert.ok(r.stdout.trim().split(/\r?\n/).every(line=>/^[a-z_0-9]+ (PASS|FAIL)$/.test(line)));
  assert.equal(r.stderr,'');assert.doesNotMatch(r.stdout,/sk_test_|cs_test_|PRIVATE/);
  assert.equal(r.status,value.length>16384?1:0);
 }
});
test('actual Windows PowerShell handoff: legacy writer, BOM-free UTF-8 and explicit BOM compatibility',t=>{
 assert.equal(process.platform,'win32','Windows PowerShell is required for this regression');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'appicel-stdin-'));
 t.after(()=>{assert.equal(path.dirname(path.resolve(dir)),path.resolve(os.tmpdir()));
  assert.ok(path.basename(dir).startsWith('appicel-stdin-'));fs.rmSync(dir,{recursive:true,force:true});});
 const source=fs.readFileSync('scripts/sandbox-support/inspect-checkout-sessions.ps1','utf8').split("$stage='file_protection'")[0];
 const original=source.replace(/  \$bytes=\[Text.UTF8Encoding\][\s\S]*?  \$child.StandardInput.Close\(\);/,"  $child.StandardInput.Write($InputText); $child.StandardInput.Close();");
 fs.writeFileSync(path.join(dir,'ids.json'),JSON.stringify(input.ids));
 for(const [mode,prefix] of [['legacy',original],['fixed',source],['explicit_bom',source],['file_legacy_array',source],['file_array',source]]){
  const file=path.join(dir,mode+'.ps1');
  const fromFile=`$ids=[IO.File]::ReadAllText((Join-Path $PSScriptRoot 'ids.json'),[Text.Encoding]::UTF8) | ConvertFrom-Json\n`+
   (mode==='file_legacy_array'?`$dummy=@{key='${input.key}';ids=$ids} | ConvertTo-Json -Depth 4 -Compress\n`:`$dummy=ConvertTo-CheckoutInput '${input.key}' $ids\n`);
  const suffix=`\n$sandbox=$PSScriptRoot\n$dummy='${json}'\n${mode.startsWith('file_')?fromFile:''}${mode==='explicit_bom'?"$dummy=[char]0xFEFF+$dummy\n":''}$result=Invoke-PrivateChild 'node' '"${tool}" --diagnose' $dummy\nWrite-Output $result.Output\nexit $result.Code\n`;
  fs.writeFileSync(file,prefix+suffix);
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',file],{encoding:'utf8'});
  assert.equal(r.status,mode==='file_legacy_array'?1:0);assert.equal(r.stderr,'');
  if(mode==='file_legacy_array'){
   assert.match(r.stdout,/ids_array FAIL/);assert.doesNotMatch(r.stdout,/sk_test_|cs_test_|PRIVATE/);continue;
  }
  assert.match(r.stdout,/stdin_utf8 PASS/);assert.match(r.stdout,/key_format PASS/);
  assert.match(r.stdout,mode==='legacy'?/stdin_bom_absent (PASS|FAIL)/:mode==='explicit_bom'?/stdin_bom_absent FAIL/:/stdin_bom_absent PASS/);
  assert.doesNotMatch(r.stdout,/sk_test_|cs_test_|PRIVATE/);
 }
});
