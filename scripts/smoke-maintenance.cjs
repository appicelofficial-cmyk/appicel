const {spawn}=require('node:child_process');const assert=require('node:assert/strict');
const port=3187,base='http://127.0.0.1:'+port;
async function phase(mode){
 const env={...process.env,APPICEL_MAINTENANCE_MODE:mode,NEXT_PUBLIC_SUPABASE_URL:'https://example.invalid',NEXT_PUBLIC_SUPABASE_ANON_KEY:'offline',SUPABASE_SERVICE_ROLE_KEY:'offline',STRIPE_SECRET_KEY:'sk_test_offline',STRIPE_WEBHOOK_SECRET:'whsec_offline',NEXT_TELEMETRY_DISABLED:'1'};
 const child=spawn(process.execPath,[require.resolve('next/dist/bin/next'),'start','-H','127.0.0.1','-p',String(port)],{env,stdio:['ignore','pipe','pipe']});
 try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('startup timeout')),15000);child.stdout.on('data',d=>{if(String(d).includes('Ready')){clearTimeout(timer);resolve()}});child.on('exit',()=>{clearTimeout(timer);reject(Error('startup failed'))})});
 const all=['create-cell','upload-cell-image','create-checkout-session','user-delete-cell','admin-delete-cell','record-view','create-comment','stripe-webhook','payment-result'];
 for(const name of all){if(mode==='orders'&&['stripe-webhook','payment-result'].includes(name))continue;const r=await fetch(base+'/api/'+name,{method:name==='payment-result'?'GET':'POST',body:name==='payment-result'?undefined:'invalid-json'});assert.equal(r.status,503);assert.equal(r.headers.get('retry-after'),'60');assert.equal((await r.json()).code,'maintenance');}
 if(mode==='orders'){assert.equal((await fetch(base+'/api/stripe-webhook',{method:'POST',body:'invalid',headers:{'stripe-signature':'invalid'}})).status,400);assert.equal((await fetch(base+'/api/payment-result')).status,400);}
 console.log(mode+': localhost HTTP gate passed');
 }finally{const ended=new Promise(r=>child.once('exit',r));child.kill();await ended;}
}
(async()=>{await phase('all');await phase('orders')})().catch(e=>{console.error(e);process.exitCode=1});
