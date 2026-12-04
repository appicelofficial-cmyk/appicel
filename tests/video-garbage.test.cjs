const {test}=require('node:test');const assert=require('node:assert/strict');
const makeLoader=require('./helpers/load-video-ts.cjs');
test('cleanup reconciles Stripe first, never treats a DB timeout as unpaid, and retries failed removal',async()=>{
 const calls=[],deleted=[];const gone='11111111-1111-4111-8111-111111111111/video.mp4',retry='22222222-2222-4222-8222-222222222222/video.mp4';
 const orders=[{id:'paid',cell_payload:{video_id:'v1'},stripe_session_id:'cs_paid'},
  {id:'expired',cell_payload:{video_id:'v2'},stripe_session_id:'cs_expired'},
  {id:'unknown',cell_payload:{video_id:'v3'},stripe_session_id:'cs_unknown'},
  {id:'absent',cell_payload:{video_id:'v4'},checkout_expires_at:new Date(Date.now()-2*86400000).toISOString()}];
 const admin={from:()=>{const q={};for(const k of ['select','eq','lt','not','order'])q[k]=()=>q;q.limit=async()=>({data:orders,error:null});return q;},
  storage:{from:()=>({remove:async paths=>{assert.equal(paths[1],paths[0].replace('video.mp4','thumbnail.jpg'));assert.equal(paths.length,2);deleted.push(paths[0]);return{error:paths[0]===retry?{}:null}}})}};
 const load=makeLoader({'./checkout':{
  findCheckoutSession:async(_s,o)=>{if(o.id==='unknown')throw Error('network');if(o.id==='absent')return null;return{id:o.stripe_session_id,client_reference_id:o.id,metadata:{orderId:o.id},payment_status:o.id==='paid'?'paid':'unpaid',status:o.id==='expired'?'expired':'complete'}},
  attachSession:async()=>{},settleCheckout:async(_a,_s,o)=>{calls.push('settle:'+o.id)},
  rpc:async(_a,name,args)=>{calls.push(name+':'+(args?.p_order_id||args?.p_id||''));if(name==='video_source_garbage')return args.p_id+'/source.mov';return name==='claim_video_garbage'?[{id:'gone',path:gone},{id:'retry',path:retry}]:true;}}});
 const result=await load('lib/video-garbage.ts').collectVideoGarbage(admin,{});
 assert.equal(result.removed,1);assert.equal(result.deferred,2);
 assert.ok(calls.indexOf('settle:paid')<calls.indexOf('claim_video_garbage:'));
 assert.ok(calls.includes('release_checkout_cell:expired'));assert.ok(calls.includes('release_checkout_cell:absent'));
 assert.ok(!calls.includes('release_checkout_cell:unknown'));assert.ok(!calls.includes('ack_video_garbage:retry'));
 assert.ok(calls.includes('ack_video_garbage:gone'));assert.deepEqual(deleted,[gone,retry]);
});
