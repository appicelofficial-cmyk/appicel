const {spawn}=require('node:child_process'),assert=require('node:assert/strict');
const port=3187,base='http://localhost:'+port;
const headers={'content-type':'application/json',origin:base};
async function phase(mode){
 const env={...process.env,APPICEL_MAINTENANCE_MODE:mode,NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'offline',SUPABASE_SERVICE_ROLE_KEY:'offline',STRIPE_MODE:'test',STRIPE_SECRET_KEY:'sk_test_offline',STRIPE_WEBHOOK_SECRET:'whsec_offline',TRANSLATION_ENABLED:'0',NEXT_TELEMETRY_DISABLED:'1'};
 const child=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)],{env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),15000);child.stdout.on('data',d=>{if(String(d).includes('Ready')){clearTimeout(timer);resolve();}});child.on('exit',()=>{clearTimeout(timer);reject(Error('startup failed'));});});
  const routes=[['create-cell','POST'],['upload-cell-image','POST'],['create-checkout-session','POST'],['checkout-owner','POST'],['edit-cell','POST'],['cell-video-upload','POST'],['cell-video-thumbnail','POST'],['user-delete-cell','POST'],['admin-delete-cell','POST'],['create-comment','POST'],['cell-video','POST'],['cell-video-thumbnail?cellId=invalid','GET'],['translate-content','GET'],['translate-content','POST'],['record-view','POST'],['stripe-webhook','POST'],['payment-result','GET']];
  for(const [route,method]of routes){const viewing=['cell-video','cell-video-thumbnail?cellId=invalid','translate-content','record-view'].includes(route);if(mode==='orders'&&(viewing||['stripe-webhook','payment-result'].includes(route)))continue;
   const r=await fetch(base+'/api/'+route,{method,headers,body:method==='POST'?'invalid-json':undefined});assert.equal(r.status,503,route);assert.equal(r.headers.get('retry-after'),'60');assert.equal((await r.json()).code,'maintenance');
  }
  const notice=await fetch(base+'/api/site-admission');assert.equal(notice.status,200);assert.equal(notice.headers.get('cache-control'),'no-store');assert.deepEqual(await notice.json(),{paused:true});
  if(mode==='orders'){
   for(const route of ['cell-video','record-view'])assert.equal((await fetch(base+'/api/'+route,{method:'POST',headers,body:'{}'})).status,400);
   assert.equal((await fetch(base+'/api/cell-video-thumbnail?cellId=invalid')).status,400);
   const translation=await fetch(base+'/api/translate-content');assert.equal(translation.status,200);assert.equal((await translation.json()).available,false);
   const unavailable=await fetch(base+'/api/translate-content',{method:'POST',headers,body:'{}'});assert.equal(unavailable.status,503);assert.equal((await unavailable.json()).error,'translation_not_configured');
   assert.equal((await fetch(base+'/api/stripe-webhook',{method:'POST',body:'invalid',headers:{'stripe-signature':'invalid'}})).status,400);
   assert.equal((await fetch(base+'/api/payment-result')).status,400);
   const status=await fetch(base+'/api/checkout-status');assert.equal(status.status,200);assert.equal((await status.json()).status,'none');
  }
  console.log(mode+': localhost HTTP maintenance checks passed; no DB or Stripe operations');
 }finally{if(child.exitCode===null){const ended=new Promise(r=>child.once('exit',r));child.kill();await ended;}}
}
(async()=>{await phase('all');await phase('orders');})().catch(e=>{console.error(e.message);process.exitCode=1;});
