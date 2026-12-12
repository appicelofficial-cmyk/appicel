const {test}=require('node:test'),assert=require('node:assert/strict');
const loader=require('./helpers/load-video-ts.cjs');
const env={ADMIN_DELETE_KEY:'unit-admin-key-at-least-16',SUPABASE_SERVICE_ROLE_KEY:'unit-service-secret',NEXT_PUBLIC_SUPABASE_URL:'https://db.invalid',NODE_ENV:'development'};
function setup(){const calls=[];const load=loader({'@supabase/supabase-js':{createClient:()=>({rpc:async(name,args)=>{if(name==='support_session_active')return {data:true,error:null};if(name==='support_mfa_state')return {data:{enabled:false,version:'11111111-1111-4111-8111-111111111111',recovery_remaining:0},error:null};calls.push({name,args});return {data:{allowed:true,retry_after:0},error:null};}})}},{process:{env}});return {load,calls,auth:load('lib/support-auth.ts')};}
test('support login uses signed, expiring httpOnly sessions and invalidates forged or rotated credentials',()=>{
 const h=setup(),request=new Request('https://app.invalid/api/support/session');assert.equal(h.auth.validSupportKey(env.ADMIN_DELETE_KEY),true);assert.equal(h.auth.validSupportKey('wrong'),false);
 const cookie=h.auth.supportCookie(request);assert.equal(cookie.name,'__Host-appicel_support');assert.equal(cookie.httpOnly,true);assert.equal(cookie.secure,true);assert.equal(cookie.sameSite,'strict');
 const signed=new Request(request.url,{headers:{cookie:cookie.name+'='+cookie.value}});assert.equal(h.auth.supportSession(signed),true);assert.equal(h.auth.supportSession(signed,Date.now()+3700000),false);
 const bad=new Request(request.url,{headers:{cookie:cookie.name+'='+cookie.value.slice(0,-1)+'z'}});assert.equal(h.auth.supportSession(bad),false);
 const other=loader({}, {process:{env:{...env,ADMIN_DELETE_KEY:'a-different-admin-key'}}})('lib/support-auth.ts');assert.equal(other.supportSession(signed),false);
});
test('support search and case reject missing sessions and cross-origin before Stripe or DB access',async()=>{
 for(const route of ['search','case','desk','cells']){
  let used=0;const load=loader({'../../../../lib/support-cases':{searchSupportCases:()=>{used++;},supportCase:()=>{used++;}}},{process:{env}});
  const api=load('app/api/support/'+route+'/route.ts');
  let r=await api.POST(new Request('https://app.invalid/api/support/'+route,{method:'POST',headers:{Origin:'https://evil.invalid'},body:'{}'}));assert.equal(r.status,403);
  r=await api.POST(new Request('https://app.invalid/api/support/'+route,{method:'POST',headers:{Origin:'https://app.invalid'},body:'{}'}));assert.equal(r.status,401);assert.match(r.headers.get('cache-control'),/no-store/);assert.equal(used,0);
 }
});
test('support session endpoint consumes a shared attempt before checking the password and logs no secret',async()=>{
 const h=setup(),api=h.load('app/api/support/session/route.ts');
 const request=password=>new Request('http://localhost:3240/api/support/session',{method:'POST',headers:{Origin:'http://localhost:3240','Content-Type':'application/json'},body:JSON.stringify({password})});
 let response=await api.POST(request('wrong'));assert.equal(response.status,401);assert.equal(h.calls.length,1);assert.equal(h.calls[0].name,'consume_support_login_attempt');assert.doesNotMatch(JSON.stringify(h.calls),/unit-admin|unit-service|127\.0\.0\.1/);
 response=await api.POST(request(env.ADMIN_DELETE_KEY));assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/HttpOnly/);assert.match(response.headers.get('set-cookie'),/SameSite=strict/i);assert.doesNotMatch(await response.text(),/unit-admin|unit-service/);
});
