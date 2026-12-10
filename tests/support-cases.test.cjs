const {test}=require('node:test'),assert=require('node:assert/strict');
const api=require('./helpers/load-video-ts.cjs')()('lib/support-cases.ts');
function setup(){
 const id='11111111-1111-4111-8111-111111111111',session={id:'cs_test_abcdefgh1234',metadata:{orderId:id},client_reference_id:id,customer_details:{email:'buyer@example.com',name:'NOT-NEEDED'},amount_total:250,currency:'jpy',payment_status:'paid',status:'complete',created:1796860800,livemode:false,payment_intent:'pi_abcdefgh1234',client_secret:'NEVER-RETURN-SECRET'};
 const calls=[],history={order_id:id,title:'title',cell_id:'cell-a',status:'paid',publication_start:'2026-12-10T00:00:00Z',publication_end:'2026-12-11T00:00:00Z',amount_yen:250,source:'order_trigger'};
 const admin={rpc:async(name,args)=>{calls.push({name,args});return {error:null,data:name==='support_order_details'?[{order_id:id,history,current:{stripe_session_id:session.id,status:'paid'},cell:null}]:{monitor:{last_observed_at:null},events:[],observations:[]}};}};
 const stripe={checkout:{sessions:{list:async args=>{calls.push({method:'sessions.list',args});return {data:[session],has_more:false};},retrieve:async id=>{calls.push({method:'sessions.retrieve',id});return session;}}},refunds:{list:async args=>{calls.push({method:'refunds.list',args});return {has_more:false,data:[{id:'re_success',status:'succeeded',amount:50,currency:'jpy',created:1796860900},{id:'re_pending',status:'pending',amount:10,currency:'jpy',created:1796860950},{id:'re_failed',status:'failed',amount:20,currency:'jpy',created:1796860960}]};}}};
 return {admin,stripe,session,calls,history,id};
}
test('email lookup uses the exact Checkout email filter and bounded date range, including guest checkouts',async()=>{
 const h=setup(),r=await api.searchSupportCases({email:'buyer@example.com',date:'2026-12-10',amount:'250'},h);
 assert.equal(r.matches.length,1);const call=h.calls.find(c=>c.method==='sessions.list');assert.equal(call.args.customer_details.email,'buyer@example.com');assert.equal(call.args.created.lt-call.args.created.gte,3*86400);
 assert.doesNotMatch(JSON.stringify(r),/NEVER-RETURN|NOT-NEEDED/);
 h.session.customer_details.email='someone-else@example.com';assert.equal((await api.searchSupportCases({email:'buyer@example.com',date:'2026-12-10'},h)).matches.length,0);
 await assert.rejects(api.searchSupportCases({email:'bad',date:'2026-12-10'},h));
});
test('support case reads live refund states, reports missing evidence as unknown, and never creates a refund',async()=>{
 const h=setup(),r=await api.supportCase(h.session.id,h);assert.equal(r.refunded,50);assert.equal(r.pendingRefund,10);assert.ok(r.display.unknownMs>0);assert.equal(r.display.estimatedFailedMs,0);assert.equal(r.readOnly,true);
 assert.doesNotMatch(JSON.stringify(r),/NEVER-RETURN|NOT-NEEDED/);assert.ok(h.calls.every(c=>!String(c.method).includes('create')));
 h.session.client_reference_id='another-order';await assert.rejects(api.supportCase(h.session.id,h));
});
test('identifier search and case keep the payment-order link when Checkout has no email',async()=>{
 const h=setup();h.session.customer_details=null;h.session.customer_email=null;
 for(const identifier of [h.session.id,h.session.payment_intent,h.id]){
  const found=await api.searchSupportCases({identifier},h);assert.equal(found.matches.length,1);assert.equal(found.matches[0].payment.email,null);assert.equal(found.matches[0].payment.orderId,h.id);assert.equal(found.matches[0].order.order_id,h.id);
 }
 const found=await api.supportCase(h.session.id,h);assert.equal(found.payment.email,null);assert.equal(found.payment.orderId,h.id);assert.equal(found.order.history.status,'paid');assert.ok(h.calls.every(c=>!String(c.method).includes('create')));
});
