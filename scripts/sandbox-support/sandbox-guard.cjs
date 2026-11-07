'use strict';
const assert=require('node:assert/strict');
const REF='axvkqoehexqjfwapnfwt';
const URL=`https://${REF}.supabase.co`;
const ORIGIN='http://localhost:3200';
const FIELDS=['NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','ADMIN_DELETE_KEY'];
function keyRole(key,role){
 // Legacy JWT keys allow checking the project binding offline. Signature is checked by Supabase later.
 assert.equal(typeof key,'string');assert.match(key,/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
 const p=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8'));
 assert.equal(p.ref,REF);assert.equal(p.role,role);
}
function validateSettings(s,webhook=true){
 assert.deepEqual(Object.keys(s).sort(),FIELDS.slice().sort());
 keyRole(s.NEXT_PUBLIC_SUPABASE_ANON_KEY,'anon');keyRole(s.SUPABASE_SERVICE_ROLE_KEY,'service_role');
 assert.match(s.STRIPE_SECRET_KEY,/^sk_test_[A-Za-z0-9]{12,}$/);
 if(webhook)assert.match(s.STRIPE_WEBHOOK_SECRET,/^whsec_[A-Za-z0-9]{12,}$/);
 else assert.ok(s.STRIPE_WEBHOOK_SECRET==='' || /^whsec_[A-Za-z0-9]{12,}$/.test(s.STRIPE_WEBHOOK_SECRET));
 assert.ok(s.ADMIN_DELETE_KEY==='' || (typeof s.ADMIN_DELETE_KEY==='string' && s.ADMIN_DELETE_KEY.length>=16 && !/[\r\n\0]/.test(s.ADMIN_DELETE_KEY)));
 return s;
}
// Return only fixed labels. Never expose assertion messages, claims, or input names.
function diagnoseField(s,field,webhook=false){
 const value=s[field];
 if(typeof value!=='string')return 'string-required';
 if(field==='NEXT_PUBLIC_SUPABASE_ANON_KEY'||field==='SUPABASE_SERVICE_ROLE_KEY'){
  if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value))return 'legacy-jwt-format-required';
  let payload;try{payload=JSON.parse(Buffer.from(value.split('.')[1],'base64url').toString('utf8'));}catch{return 'jwt-payload-invalid';}
  if(!payload||typeof payload!=='object')return 'jwt-payload-invalid';
  if(payload.ref!==REF)return 'isolated-project-required';
  if(payload.role!==(field==='NEXT_PUBLIC_SUPABASE_ANON_KEY'?'anon':'service_role'))return 'assigned-role-required';
  return null;
 }
 if(field==='STRIPE_SECRET_KEY')return /^sk_test_[A-Za-z0-9]{12,}$/.test(value)?null:'test-secret-format-required';
 if(field==='STRIPE_WEBHOOK_SECRET')return (!webhook&&value==='')||/^whsec_[A-Za-z0-9]{12,}$/.test(value)?null:'webhook-secret-format-required';
 if(field==='ADMIN_DELETE_KEY')return value===''||(value.length>=16&&!/[\r\n\0]/.test(value))?null:'empty-or-safe-minimum-16-characters-required';
 return 'unsupported-field';
}
function validateEnvironment(e){
 try{
 assert.equal(e.APPICEL_ISOLATED_SANDBOX,'1');assert.equal(e.NODE_ENV,'development');
 assert.equal(e.NEXT_PUBLIC_SUPABASE_URL,URL);assert.equal(e.NEXT_PUBLIC_SITE_URL,ORIGIN);
 for(const k of ['VERCEL','VERCEL_URL','POSTING_TRUSTED_IP_HEADER','PV_TRUSTED_IP_HEADER','COMMENT_TRUSTED_IP_HEADER','ADMIN_DELETE_TRUSTED_IP_HEADER'])assert.ok(!e[k]);
 validateSettings(Object.fromEntries(FIELDS.map(k=>[k,e[k]])));
 }catch{throw new Error("Sandbox configuration rejected (values suppressed)");}
}
function osEnvironment(source){
 const e={};for(const k of ['SystemRoot','WINDIR','PATH','Path','TEMP','TMP','COMSPEC','PATHEXT','LOCALAPPDATA','APPDATA','USERPROFILE'])if(source[k])e[k]=source[k];return e;
}
function appEnvironment(s,source){
 validateSettings(s);
 const env={...osEnvironment(source),...s,NEXT_PUBLIC_SUPABASE_URL:URL,NEXT_PUBLIC_SITE_URL:ORIGIN,
  NODE_ENV:'development',NEXT_TELEMETRY_DISABLED:'1',APPICEL_ISOLATED_SANDBOX:'1'};
 validateEnvironment(env);return env;
}
module.exports={REF,URL,ORIGIN,FIELDS,validateSettings,validateEnvironment,osEnvironment,appEnvironment,diagnoseField};
