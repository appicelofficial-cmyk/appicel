'use strict';
const fs=require('node:fs');const path=require('node:path');
const guard=require('./sandbox-guard.cjs');
function diagnose(root,{webhook=false,write=line=>console.log(line),source=process.env}={}){
 let failed=false;
 const report=(stage,ok,reason)=>{if(!ok)failed=true;write(`${ok?'PASS':'FAIL'}: ${stage}${reason&&(!ok||stage.startsWith('cli-'))?' / '+reason:''}`);};
 let raw,settings;
 try{raw=fs.readFileSync(path.resolve(root,'../settings.json'),'utf8');report('settings-read',true);}catch{report('settings-read',false,'file-missing-or-unreadable');}
 if(raw!==undefined){try{settings=JSON.parse(raw.replace(/^\uFEFF/,''));report('settings-json',true);}catch{report('settings-json',false,'invalid-json');}}
 else report('settings-json',false,'blocked-by-settings-read');
 try{report('environment-files',!fs.readdirSync(root).some(n=>n==='.env'||n.startsWith('.env.')),'env-files-must-be-absent');}catch{report('environment-files',false,'directory-unreadable');}
 const object=settings!==null&&typeof settings==='object'&&!Array.isArray(settings);
 const shape=object&&Object.keys(settings).length===guard.FIELDS.length&&guard.FIELDS.every(k=>Object.hasOwn(settings,k));
 report('settings-fields',!!shape,'exact-expected-fields-required');
 for(const field of guard.FIELDS){
  const reason=object?guard.diagnoseField(settings,field,webhook):'blocked-by-settings-json';
  report(field,!reason,reason);
 }
 if(shape){try{guard.validateSettings(settings,webhook);report('configuration-guard',true);}catch{report('configuration-guard',false,'configuration-rejected');}}
 else report('configuration-guard',false,'blocked-by-settings-fields');
 // Inspect PATH entries only. Never execute Stripe, even with --version.
 let found=false;
 try{
  const env=guard.osEnvironment(source);const paths=(env.PATH||env.Path||'').split(path.delimiter).filter(Boolean);
  const names=process.platform==='win32'?['stripe.exe','stripe.com']:['stripe'];
  found=paths.some(dir=>names.some(name=>{try{const file=path.join(dir.replace(/^"|"$/g,''),name);return fs.statSync(file).isFile();}catch{return false;}}));
  report('cli-discovery',found,found?'binary-present-only':'stripe-binary-not-found-on-path');
 }catch{report('cli-discovery',false,'path-inspection-failed');}
 report('cli-launch',true,'offline-policy-no-process-started');
 return !failed;
}
module.exports={diagnose};
if(require.main===module){try{process.exitCode=diagnose(path.resolve(process.argv[2]||__dirname))?0:1;}catch{console.error('FAIL: offline-diagnostics / internal-error-suppressed');process.exitCode=1;}}
