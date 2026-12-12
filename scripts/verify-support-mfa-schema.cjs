'use strict';
// Fixed appicel-test only. Checks schema/anonymous denial; does not enroll MFA,
// issue credentials, or modify orders/payments/posts. Never prints RPC bodies.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),guard=require('./sandbox-support/sandbox-guard.cjs');
async function main(){let stage='configuration';try{
 const settings=JSON.parse(fs.readFileSync(path.resolve(process.argv[2]),'utf8').replace(/^\uFEFF/,''));guard.validateSettings(settings);
 const admin=settings.SUPABASE_SERVICE_ROLE_KEY,anon=settings.NEXT_PUBLIC_SUPABASE_ANON_KEY,headers=key=>({apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'});
 const rpc=async(name,args,key)=>{const r=await fetch(guard.URL+'/rest/v1/rpc/'+name,{method:'POST',headers:headers(key),body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});return {status:r.status,data:await r.json()};};
 const entries=[['support_mfa_state',{}],['support_mfa_gate',{}],['support_mfa_begin',{p_expected:null,p_pending:null,p_secret:'invalid'}],['support_mfa_enable',{p_expected:null,p_pending:null,p_counter:null,p_codes:[]}],['support_mfa_claim',{p_expected:null,p_counter:null,p_recovery_hash:null}],['support_mfa_codes',{p_expected:null,p_codes:[]}],['support_mfa_cancel',{p_expected:null,p_pending:null}]];
 stage='schema';const r=await fetch(guard.URL+'/rest/v1/',{headers:headers(admin),signal:AbortSignal.timeout(15000)});assert.equal(r.status,200);const spec=await r.json();assert.ok(entries.every(([n])=>spec.paths?.['/rpc/'+n]));
 stage='anonymous-access';for(const [n,a] of entries){const r=await rpc(n,a,anon);assert.ok([401,403].includes(r.status));assert.equal(r.data.code,'42501');}
 stage='state-read';const state=await rpc('support_mfa_state',{},admin);assert.equal(state.status,200);assert.equal(typeof state.data.enabled,'boolean');assert.ok(Number.isInteger(state.data.recovery_remaining));
 const report={project:guard.REF,rpcsPresent:7,anonymousAccessDenied:7,stateRead:true,mfaEnabled:state.data.enabled,credentialsCreated:false,ordersOrPaymentsChanged:false};const out='review-artifacts/support-mfa-live';fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'schema-evidence.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }catch{console.error('MFA schema check failed at '+stage+' (values suppressed).');process.exitCode=1;}}
main();
