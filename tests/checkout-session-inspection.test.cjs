const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {EventEmitter}=require('node:events');
const https=require('node:https');
const {inspect,getSession}=require('../scripts/sandbox-support/inspect-checkout-sessions.cjs');
const ids=Array.from({length:7},(_,i)=>'cs_test_synthetic'+i);
const key='sk_test_synthetic12345678';
const session=(id,extra={})=>({id,object:'checkout.session',status:'complete',payment_status:'paid',livemode:false,
 created:1700000000,expires_at:1700003600,customer_details:{email:'PRIVATE_SENTINEL'},url:'https://PRIVATE_SENTINEL',...extra});
test('seven input-ordered results contain exactly six allowed fields and UTC timestamps',async()=>{
 const seen=[];const rows=await inspect({key,ids},async(id,k)=>{seen.push(id);assert.equal(k,key);return {statusCode:200,body:JSON.stringify(session(id))};});
 assert.deepEqual(seen,ids);assert.equal(rows.length,7);
 for(const [i,row] of rows.entries())assert.deepEqual(row,{number:i+1,status:'complete',payment_status:'paid',livemode:false,
  created_at:'2023-11-14T22:13:20.000Z',expires_at:'2023-11-14T23:13:20.000Z'});
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_SENTINEL|cs_test_|sk_test_|customer|https:/);
});
test('404 does not imply expired or unpaid; authentication, permission, network and HTTP errors differ',async()=>{
 const codes=[404,401,403,429,500,302,null];let n=0;
 const rows=await inspect({key,ids},async()=>{const code=codes[n++];if(code===null)throw Error(key+' PRIVATE_SENTINEL');return {statusCode:code,body:'PRIVATE_SENTINEL'};});
 assert.deepEqual(rows.map(r=>r.status),['現在のテストキーでは見つからない','authentication_error','permission_error','rate_limited','stripe_server_error','unexpected_http_error','communication_error']);
 for(const row of rows){assert.equal(row.payment_status,null);assert.equal(row.livemode,null);assert.equal(row.created_at,null);assert.equal(row.expires_at,null);}
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_SENTINEL|sk_test_|expired|unpaid/);
});
test('invalid key, count, duplicate, live IDs and path injection fail before any transport call',async()=>{
 let calls=0;const transport=async()=>{calls++;throw Error();};
 for(const input of [{key:'sk_live_private',ids},{key:'rk_test_private',ids},{key,ids:ids.slice(1)},
  {key,ids:[...ids,ids[0]]},{key,ids:ids.map(()=>ids[0])},{key,ids:[...ids.slice(1),'cs_live_bad']},
  {key,ids:[...ids.slice(1),'cs_test_a/../../refund']},{key,ids:[...ids.slice(1),1]}]){
  await assert.rejects(inspect(input,transport),/invalid_input/);
 }
 assert.equal(calls,0);
});
test('malformed, live, mismatched, non-allowlisted values and invalid timestamps never echo payloads',async()=>{
 const bodies=['not JSON',session(ids[1],{livemode:true}),session('cs_test_other'),session(ids[3],{status:'PRIVATE_SENTINEL'}),
  session(ids[4],{payment_status:'PRIVATE_SENTINEL'}),session(ids[5],{created:'PRIVATE_SENTINEL'}),session(ids[6],{expires_at:Infinity})];
 let n=0;const rows=await inspect({key,ids},async()=>({statusCode:200,body:typeof bodies[n]==='string'?bodies[n++]:JSON.stringify(bodies[n++])}));
 assert.ok(rows.every(r=>r.status==='response_invalid'));
 assert.doesNotMatch(JSON.stringify(rows),/PRIVATE_SENTINEL|sk_test_|customer|https:/);
});
test('real transport constructs only a fixed HTTPS GET; does not follow redirects or use environment credentials',async t=>{
 const original=https.request;const calls=[];
 t.after(()=>{https.request=original;});
 https.request=(options,callback)=>{
  calls.push(options);const request=new EventEmitter();
  request.setTimeout=ms=>{assert.equal(ms,15000);};
  request.end=()=>queueMicrotask(()=>{const response=new EventEmitter();response.statusCode=302;callback(response);
   response.emit('data',Buffer.from('PRIVATE_SENTINEL'));response.emit('end');});
  return request;
 };
 const result=await getSession(ids[0],key);assert.equal(result.statusCode,302);assert.equal(calls.length,1);
 assert.deepEqual(calls[0],{hostname:'api.stripe.com',port:443,method:'GET',path:'/v1/checkout/sessions/'+ids[0],
  headers:{Authorization:'Bearer '+key,Accept:'application/json'},rejectUnauthorized:true,agent:false});
});
test('wrapper keeps metadata/git checks and transmits only test key and IDs over stdin',()=>{
 const source=fs.readFileSync('scripts/sandbox-support/inspect-checkout-sessions.ps1','utf8');
 assert.match(source,/Get-SandboxMetadataFailure/);assert.match(source,/check-ignore --quiet/);
 assert.match(source,/ls-files --error-unmatch/);assert.match(source,/EnvironmentVariables.Clear\(\)/);
 assert.match(source,/StandardInput.BaseStream.Write\(\$bytes,0,\$bytes.Length\)/);assert.match(source,/UTF8Encoding\]::new\(\$false,\$true\)/);
 assert.match(source,/ConvertTo-CheckoutInput \$settings.STRIPE_SECRET_KEY \$ids/);
 assert.match(source,/ids=\[string\[\]\]\$Ids/);
 assert.doesNotMatch(source,/Set-Acl|WriteAllText|WriteAllBytes|Set-Content|\.env\.local|STRIPE_API_KEY/);
});
