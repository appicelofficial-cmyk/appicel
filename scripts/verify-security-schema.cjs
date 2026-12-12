'use strict';
// Metadata and access checks only. Invalid anonymous RPC arguments cannot write,
// even if a privilege was accidentally granted. Never prints response bodies.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{parseEnv}=require('node:util');
const guard=require('./sandbox-support/sandbox-guard.cjs');
async function main(){let stage='configuration';try{
 const production=process.argv.includes('--production');
 const file=process.argv.slice(2).find(a=>!a.startsWith('--'));if(!file)throw Error();
 const settings=production?parseEnv(fs.readFileSync(path.resolve(file),'utf8')):JSON.parse(fs.readFileSync(path.resolve(file),'utf8').replace(/^\uFEFF/,''));
 const ref=production?'vrtykwkzihmrqfgucewr':guard.REF,url='https://'+ref+'.supabase.co';
 if(production){assert.equal(settings.NEXT_PUBLIC_SUPABASE_URL,url);const claims=JSON.parse(Buffer.from(settings.SUPABASE_SERVICE_ROLE_KEY.split('.')[1],'base64url'));assert.equal(claims.ref,ref);assert.equal(claims.role,'service_role');}else guard.validateSettings(settings);
 const anon=settings.NEXT_PUBLIC_SUPABASE_ANON_KEY,admin=settings.SUPABASE_SERVICE_ROLE_KEY;
 const headers=key=>({apikey:key,...(key.startsWith('eyJ')?{Authorization:'Bearer '+key}:{}),'Content-Type':'application/json'});
 const request=(p,key,body)=>fetch(url+'/rest/v1/'+p,{headers:headers(key),...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
 const entries=[['consume_user_delete_attempt',{p_ip_hash:null,p_cell_id:null}],['record_cell_view',{p_cell_id:null,p_viewer_id:null,p_ip_hash:null}],['support_session_active',{p_hash:'0'.repeat(64)}],['support_session_revoke',{p_hash:null}]];
 stage='schema';const schema=await request('',admin);assert.equal(schema.status,200);const spec=await schema.json();assert.ok(entries.every(([n])=>spec.paths?.['/rpc/'+n]));
 stage='anonymous-rpc-denial';for(const [name,args] of entries){const r=await request('rpc/'+name,anon,args),value=await r.json();assert.ok([401,403].includes(r.status));assert.equal(value.code,'42501');}
 stage='public-read';for(const table of ['cells','cell_views','cell_images','cell_links','comments']){const r=await request(table+'?select=*&limit=0',anon);assert.equal(r.status,200);await r.body.cancel();}
 stage='private-denial';let privateReadsDenied=0;const optionalTablesNotExposed=[];
 for(const table of ['cell_delete_passwords','free_cell_posts','image_upload_logs','pending_cell_orders']){
  const r=await request(table+'?select=*&limit=0',anon),value=await r.json();
  // The old upload log never existed in some test installations. Its absence
  // from both the service schema and anonymous endpoint is not a grant failure.
  if(table==='image_upload_logs'&&!spec.paths?.['/'+table]&&r.status===404&&value.code==='PGRST205'){optionalTablesNotExposed.push(table);continue;}
  assert.ok([401,403].includes(r.status));assert.equal(value.code,'42501');privateReadsDenied++;
 }
 stage='session-check';const active=await request('rpc/support_session_active',admin,{p_hash:'0'.repeat(64)});assert.equal(active.status,200);assert.equal(typeof await active.json(),'boolean');
 const report={project:ref,rpcsPresent:4,anonymousRpcsDenied:4,publicReads:5,privateReadsDenied,optionalTablesNotExposed,sessionCheck:true,realSessionUsed:false,postsOrPaymentsChanged:false};
 const out='review-artifacts/security-hardening-'+(production?'production':'test');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'schema-evidence.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }catch{console.error('Security schema check failed at '+stage+' (values suppressed).');process.exitCode=1;}}
main();
