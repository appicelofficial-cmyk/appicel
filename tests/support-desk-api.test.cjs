const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),loader=require('./helpers/load-video-ts.cjs');
const env={SUPPORT_ADMIN_KEY:'desk-test-admin-at-least-16',SUPABASE_SERVICE_ROLE_KEY:'test-service',NEXT_PUBLIC_SUPABASE_URL:'https://invalid.example',NODE_ENV:'development'};
test('desk API requires a signed session, bounds bodies, and exposes only the fixed RPC allowlist',async()=>{
 const calls=[],load=loader({'@supabase/supabase-js':{createClient:()=>({rpc:async(n,args)=>{if(n==='support_session_active')return {data:true,error:null};if(n==='support_mfa_state')return {data:{enabled:false,version:'11111111-1111-4111-8111-111111111111',recovery_remaining:0},error:null};calls.push({n,args});return {data:{rows:[]},error:null};}})}},{process:{env}}),auth=load('lib/support-auth.ts'),route=load('app/api/support/desk/route.ts');
 const c=auth.supportCookie(new Request('https://app.invalid/api/support/desk')),headers={Origin:'https://app.invalid',cookie:c.name+'='+c.value};
 const request=body=>new Request('https://app.invalid/api/support/desk',{method:'POST',headers,body:typeof body==='string'?body:JSON.stringify(body)});
 assert.equal((await route.POST(request({action:'requests'}))).status,200);assert.equal(calls[0].n,'support_requests_list');
 assert.equal((await route.POST(request({action:'finish_checkout_cell'}))).status,400);assert.equal(calls.length,1);
 assert.equal((await route.POST(request(' '.repeat(33000)))).status,413);assert.equal(calls.length,1);
 assert.equal((await route.POST(request({action:'request_save',data:{},key:'bad-key',version:0}))).status,400);assert.equal(calls.length,1);
});
test('desk API reports a concurrent update without leaking DB details or creating a financial action',async()=>{
 const calls=[],api=loader({'@supabase/supabase-js':{createClient:()=>({rpc:async(n,args)=>{if(n==='support_session_active')return {data:true,error:null};if(n==='support_mfa_state')return {data:{enabled:false,version:'11111111-1111-4111-8111-111111111111',recovery_remaining:0},error:null};calls.push({n,args});return {error:{code:'40001',message:'PRIVATE DATABASE DETAILS'},data:null};}})}},{process:{env}}),auth=api('lib/support-auth.ts'),cookie=auth.supportCookie(new Request('https://app.invalid/api/support/desk'));
 const response=await api('app/api/support/desk/route.ts').POST(new Request('https://app.invalid/api/support/desk',{method:'POST',headers:{Origin:'https://app.invalid',cookie:cookie.name+'='+cookie.value},body:JSON.stringify({action:'request_save',id:null,version:0,data:{},key:crypto.randomUUID()})}));
 assert.equal(response.status,409);assert.doesNotMatch(await response.text(),/PRIVATE DATABASE|test-service|desk-test/);assert.equal(calls[0].n,'support_request_save');assert.equal(calls.length,1);
});
