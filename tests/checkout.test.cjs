const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const ts = require('typescript');
const compiled = new Map();
function setup(options = {}) {
  const env = { APPICEL_ISOLATED_SANDBOX:'1', NODE_ENV:'production',VERCEL:'1',NEXT_PUBLIC_SUPABASE_URL:'https://db.invalid',
    SUPABASE_SERVICE_ROLE_KEY:'fake-service-key',STRIPE_SECRET_KEY:'fake-stripe-key',STRIPE_WEBHOOK_SECRET:'fake-webhook' };
  const mac = s => crypto.createHmac('sha256',env.SUPABASE_SERVICE_ROLE_KEY).update(`appicel:checkout-owner:${s}`).digest('hex');
  const nonce='a'.repeat(64),cookie=`__Host-appicel_checkout_owner=${nonce}.${mac(nonce)}`;
  const payload={x:0,y:0,title:'post',author:'a',description:'d',plan_id:'normal_1d',plan_label:'plan',price_yen:100,rental_days:1,
    image_url:'image',original_image_url:'original',images:[],links:[{link_url:'example.com'}],link_url:'javascript:bad'};
  const order={id:'order',status:'pending',reservation_version:1,owner_hash:mac(`hash:${nonce}`),
    checkout_origin:'https://app.invalid',cell_payload:payload,reservation_created_at:new Date().toISOString(),
    checkout_expires_at:new Date(Date.now()+1860000).toISOString(),hold_until:new Date(Date.now()+1920000).toISOString()};
  const state={logs:[],rpc:[],creates:[],retrieves:[],expires:[],refunds:[],order,session:null,reserved:false};
  function session() { return {id:'cs_test_session1234',livemode:false,mode:'payment',status:'open',payment_status:'unpaid',client_reference_id:'order',
    metadata:{orderId:'order'},expires_at:Math.floor(Date.parse(order.checkout_expires_at)/1000),
    amount_total:100,currency:'jpy',payment_intent:'pi_test',url:'https://checkout.invalid'}; }
  state.session=options.noSession?null:session();
  if(options.paid) {state.session.status='complete';state.session.payment_status='paid';}
  if(options.expired) state.session.status='expired';
  if(options.legacy) order.reservation_version=null;
  if(options.orderStatus) order.status=options.orderStatus;
  if(options.outsideWindow) { order.checkout_expires_at=new Date(Date.now()+100000).toISOString(); order.hold_until=new Date(Date.now()+160000).toISOString(); }
  const admin={
    rpc:async(name,args)=>{
      state.rpc.push({name,args});
      if(name==='consume_posting_attempt') return {data:{allowed:!options.limited,retry_after:options.limited?123:0},error:null};
      if(name==='board_availability') return options.dbError ? {data:null,error:{message:'private'}} : {data:{server_now:new Date().toISOString(),cells:[],holds:[{x:0,y:0,expires_at:order.hold_until,order_id:'must-not-expose',owner_hash:'must-not-expose',cell_payload:payload}]},error:null};
      if(name==='reserve_checkout_cell') {
        if(options.newUsdOrder) {Object.assign(payload,args.p_payload);state.session.currency='usd';state.session.amount_total=payload.amount_minor;}
        if(options.busy) return {data:{status:'busy'},error:null};
        const existing=state.reserved;state.reserved=true;
        return {data:{status:existing?'existing':'reserved',order},error:null};
      }
      if(name==='attach_checkout_session') {
        if(options.attachFails && !state.attachFailed) {state.attachFailed=true;return {data:null,error:{message:'private'}};}
        order.stripe_session_id=args.p_session_id;return {data:true,error:null};
      }
      if(name==='finish_checkout_cell') {
        if(options.conflict || args.p_amount !== (payload.amount_minor??100) || args.p_currency !== (payload.currency??'jpy')) {order.status='refund_required';return {data:{status:'refund_required'},error:null};}
        order.status='paid';return {data:options.settleResult||{status:'paid',cell_id:'synthetic-cell'},error:null};
      }
      if(name==='record_checkout_refund') {order.status=args.p_refund_id?'cell_taken_refunded':'refund_failed';return {data:true,error:null};}
      if(name==='release_checkout_cell') {order.status='cancelled';return {data:true,error:null};}
      throw Error(`Unexpected RPC ${name}`);
    },
    from:()=>{
      const filters={};const q={};
      for(const method of ['select','order','limit'])q[method]=()=>q;
      q.eq=(key,value)=>{filters[key]=value;return q;};
      const data=()=>filters.owner_hash && filters.owner_hash!==order.owner_hash ? null : order;
      q.single=q.maybeSingle=async()=>({data:data(),error:null});
      q.then=resolve=>resolve({data:data()?[order]:[],error:null});return q;
    },
  };
  class Stripe {
    constructor(){
      this.checkout={sessions:{
        create:async(params,request)=>{
          state.creates.push({params,request});
          state.session ||= session();
          if(options.createLost && !state.createLost){state.createLost=true;throw Error('private connection lost');}
          return state.session;
        },
        retrieve:async id=>{state.retrieves.push(id);if(options.retrieveFails) throw Error('private');return state.session;},
        list:()=>({async *[Symbol.asyncIterator](){if(state.session)yield state.session;}}),
        expire:async id=>{state.expires.push(id);if(options.cancelPaid){state.session.payment_status='paid';state.session.status='complete';}
          else if(!options.expireFails) state.session.status='expired';else throw Error('private');return state.session;},
      }};
      this.webhooks={constructEvent:()=>{if(options.badSignature)throw Error('private');return {id:'evt_synthetic123',livemode:false,type:options.event||'checkout.session.completed',data:{object:{id:'cs_test_session1234'}}};}};
      this.refunds={create:async(params,request)=>{state.refunds.push({params,request});if(options.refundFails)throw Error('private');return {id:'re_test',status:'succeeded'};}};
    }
  }
  const mocks={
    '../../../lib/bounded-json':{boundedJson:async request=>request.json(),BodyError:class extends Error{}},
    '../../../lib/campaign-store':{releaseCampaign:async()=>({enabled:false,version:0})},
    "./admission-store":{admissionPaused:async()=>false},stripe:Stripe,'@supabase/supabase-js':{createClient:()=>admin},'next/server':{
    NextResponse:{json:(data,init)=>({data,status:init?.status||200,headers:init?.headers,cookies:{set:()=>{}}})},
  }};
  const modules=new Map();
  function load(file){file=path.normalize(file);if(modules.has(file))return modules.get(file);
    if(!compiled.has(file))compiled.set(file,ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText);
    const exports={};modules.set(file,exports);vm.runInNewContext(compiled.get(file),{exports,URL,Buffer,console:{info:line=>state.logs.push(JSON.parse(line))},process:{env},require:name=>name in mocks?mocks[name]:name.startsWith('.')?load(path.join(path.dirname(file),`${name}.ts`)):require(name)});return exports;}
  const request=(body={},headers={})=>({url:'https://app.invalid/api',headers:new Headers({cookie,origin:'https://app.invalid','stripe-signature':'fake','x-vercel-forwarded-for':'203.0.113.1',...headers}),json:async()=>body,text:async()=>''});
  const body={priceQuote:{version:0,amountMinor:100},x:0,y:0,title:'post',planId:'normal_1d',checkoutAttemptId:'request-key-123456',images:[{image_url:'image'}],links:[]};
  return {state,order,request,body,load,create:()=>load('app/api/create-checkout-session/route.ts').POST(request(body)),
    status:(action)=>load('app/api/checkout-status/route.ts')[action?'POST':'GET'](request({action})),
    webhook:()=>load('app/api/stripe-webhook/route.ts').POST(request())};
}

test('owner proof cannot be forged or replaced by viewer_id',async()=>{
  const h=setup();const owner=h.load('lib/checkout-owner.ts').checkoutOwner;
  assert.equal(owner(h.request()),h.order.owner_hash);
  assert.equal(owner(h.request({}, {cookie:'appicel_checkout_owner=forged','viewer_id':'viewer'})),null);
  assert.equal(owner(h.request({}, {cookie:''})),null);
  const result=await h.load('app/api/create-checkout-session/route.ts').POST(h.request(h.body,{cookie:''}));
  assert.equal(result.status,409);assert.equal(h.state.rpc.length,0);
});
test('hold created only after validation/rate check; conflict never creates Stripe session',async()=>{
  const limited=setup({limited:true});assert.equal((await limited.create()).status,429);
  assert.deepEqual(limited.state.rpc.map(r=>r.name),['consume_posting_attempt']);assert.equal(limited.state.creates.length,0);
  const busy=setup({busy:true});assert.equal((await busy.create()).status,409);assert.equal(busy.state.creates.length,0);
  const invalid=setup();invalid.body.x=32;assert.equal((await invalid.create()).status,400);assert.equal(invalid.state.rpc.length,0);
});
test('Stripe parameters fix expiry, use Dashboard payment methods, disable recovery, and reuse one idempotency key',async()=>{
  const h=setup();assert.equal((await h.create()).status,200);assert.equal((await h.create()).status,200);
  assert.equal(h.state.creates.length,1);
  const {params,request}=h.state.creates[0];
  assert.equal(params.payment_method_types,undefined);assert.equal(params.after_expiration.recovery.enabled,false);
  assert.equal(params.expires_at,Math.floor(Date.parse(h.order.checkout_expires_at)/1000));
  assert.equal(request.idempotencyKey,'appicel-checkout-order');
});
test('checkout language and product label come from the persisted order, including on retry',async()=>{
 const h=setup();h.order.cell_payload.plan_label='プレミアム1日';h.order.cell_payload.display_locale='fr';h.body.locale='de';
 assert.equal((await h.create()).status,200);const params=h.state.creates[0].params;
 assert.equal(params.locale,'fr');assert.equal(params.line_items[0].price_data.product_data.name,'Appicel Premium · 1 jour');
 h.body.locale='en';assert.equal((await h.create()).status,200);assert.equal(h.state.creates.length,1);
 h.order.cell_payload.display_locale='zh-Hant';assert.equal(h.load('lib/checkout.ts').checkoutParams(h.order).locale,'zh-TW');
 for(const code of ['id','ru','vi','th','it','ar','el','pl','fa']){
  h.order.cell_payload.display_locale=code;
  const localized=h.load('lib/checkout.ts').checkoutParams(h.order);
  assert.equal(localized.locale,['ar','fa'].includes(code)?'en':code);
  assert.equal(localized.line_items[0].price_data.currency,'jpy');assert.equal(localized.line_items[0].price_data.unit_amount,100);
  assert.doesNotMatch(localized.line_items[0].price_data.product_data.name,/プレミアム/);
 }
});

test('lost Stripe response or failed DB attachment recovers original session without another create',async()=>{
  for(const options of [{noSession:true,createLost:true},{attachFails:true}]){
    const h=setup(options);assert.equal((await h.create()).status,503);assert.equal((await h.create()).status,200);
    assert.equal(h.state.creates.length,1);assert.equal(h.order.stripe_session_id,'cs_test_session1234');
  }
});
test('session creation never restarts after its creation window or pruned Stripe key',async()=>{
  const h=setup({noSession:true,outsideWindow:true});assert.equal((await h.create()).status,409);
  assert.equal(h.state.creates.length,0);assert.equal((await h.status('resume')).data.status,'recovering');assert.equal(h.state.creates.length,0);
});
test('cancel URL/status GET never expires an open session; explicit cancel releases only after Stripe confirms expired',async()=>{
  const h=setup();assert.equal((await h.status()).data.status,'open');assert.equal(h.state.expires.length,0);
  assert.equal((await h.status('cancel')).data.status,'expired');assert.equal(h.state.expires.length,1);
  assert.equal(h.state.rpc.filter(r=>r.name==='release_checkout_cell').length,1);
  const fail=setup({expireFails:true});assert.equal((await fail.status('cancel')).data.status,'open');
  assert.equal(fail.state.rpc.some(r=>r.name==='release_checkout_cell'),false);
});
test('payment racing with cancel is finalized, never released; unknown creation outcome remains protected',async()=>{
  const paid=setup({cancelPaid:true});assert.equal((await paid.status('cancel')).data.status,'paid');
  assert.equal(paid.state.rpc.some(r=>r.name==='release_checkout_cell'),false);
  const unknown=setup({noSession:true});assert.equal((await unknown.status('cancel')).data.status,'recovering');
  assert.equal(unknown.state.rpc.length,0);assert.equal(unknown.state.creates.length,0);
});
test('Webhook duplicates/out-of-order expiration use authoritative paid state and do not release claims',async()=>{
  const h=setup({paid:true,event:'checkout.session.expired'});
  assert.equal((await h.webhook()).data.status,'paid');assert.equal((await h.webhook()).data.alreadyProcessed,true);
  assert.equal(h.state.rpc.filter(r=>r.name==='finish_checkout_cell').length,1);
  assert.equal(h.state.rpc.some(r=>r.name==='release_checkout_cell'),false);
  const saved=h.state.rpc.find(r=>r.name==='finish_checkout_cell').args.p_payload;
  assert.equal(saved.link_url,null);assert.equal(saved.links[0].link_url,'https://example.com/');
});
test('legacy delayed payment succeeds or is refunded with stable key; failures remain retryable and recorded',async()=>{
  for(const options of [{},{conflict:true},{conflict:true,refundFails:true}]){
    const h=setup({paid:true,legacy:true,event:'checkout.session.async_payment_succeeded',...options});const result=await h.webhook();
    assert.equal(result.status,options.refundFails?503:200);
    if(options.conflict)assert.equal(h.state.refunds[0].request.idempotencyKey,'appicel-cell-taken-refund-order');
    assert.equal(h.order.status,options.refundFails?'refund_failed':options.conflict?'cell_taken_refunded':'paid');
  }
});
test('bad signature/session identity are rejected; incompatible paid amounts enter refund flow',async()=>{
  const bad=setup({badSignature:true});assert.equal((await bad.webhook()).status,400);assert.equal(bad.state.rpc.length,0);
  for(const change of [s=>s.client_reference_id='another']){
    const h=setup({paid:true});change(h.state.session);assert.equal((await h.webhook()).status,503);
    assert.equal(h.state.rpc.some(r=>r.name==='finish_checkout_cell'),false);
  }
  for(const change of [s=>s.amount_total=1,s=>s.currency='usd']) {
    const h=setup({paid:true});change(h.state.session);assert.equal((await h.webhook()).data.status,'cell_taken_refunded');
    assert.equal(h.state.refunds.length,1);
  }
});
test('public availability allowlists only coordinates/expiry; DB failure never yields empty-success',async()=>{
  const h=setup();const result=await h.load('app/api/board-availability/route.ts').GET();
  assert.equal(result.status,200);assert.doesNotMatch(JSON.stringify(result),/must-not-expose|owner_hash|cell_payload|order_id/);
  const failed=setup({dbError:true});assert.equal((await failed.load('app/api/board-availability/route.ts').GET()).status,503);
});

 test('webhook audit distinguishes atomic result, duplicate race, unknown, and failure without payloads',async()=>{
  for(const [options,outcome,status] of [
   [{paid:true},'finalized_now',200],
   [{paid:true,settleResult:{status:'paid',already_processed:true}},'already_processed',200],
   [{paid:true,settleResult:{status:'paid'}},'paid_origin_unknown',200],
   [{paid:true,orderStatus:'paid'},'already_processed',200],
   [{paid:true,retrieveFails:true},'retry_required',503],
   [{expired:true},'release_requested',200],
   [{},'no_action',200]
  ]){
   const h=setup(options);assert.equal((await h.webhook()).status,status);
   assert.deepEqual(JSON.parse(JSON.stringify(h.state.logs)),[{source:'sandbox_webhook',event_id:'evt_synthetic123',outcome,http_status:status}]);
  }
  for(const options of [{badSignature:true},{event:'customer.created'}]){
   const h=setup(options);await h.webhook();assert.equal(h.state.logs.length,0);
  }
 });

test('checkout rejects multiple/unuploaded videos and normal plans before reserving or charging',async()=>{
 for(const override of [{videos:['a','b']},{videoId:['a']},{videoId:'bad'},{videoId:'11111111-1111-4111-8111-111111111111'}]){
  const h=setup();Object.assign(h.body,override);assert.equal((await h.create()).status,400);assert.equal(h.state.creates.length,0);assert.equal(h.state.rpc.length,0);
 }
 const h=setup();Object.assign(h.body,{planId:'premium_1d',videoId:'11111111-1111-4111-8111-111111111111'});assert.equal((await h.create()).status,200);
 assert.equal(h.state.rpc.find(r=>r.name==='reserve_checkout_cell').args.p_payload.video_id,h.body.videoId);
});

test('all four new plans use server-owned USD cents even when the browser forges prices; free and 30-day sales are retired',async()=>{
 for(const [plan,amount] of [['normal_1d',100],['normal_7d',600],['premium_1d',300],['premium_7d',1800]]){
  const h=setup({newUsdOrder:true});h.body.planId=plan;Object.assign(h.body,{amount_minor:1,price_yen:1,currency:'jpy'});
  assert.equal((await h.create()).status,200);const params=h.state.creates[0].params;
  assert.equal(params.line_items[0].price_data.currency,'usd');assert.equal(params.line_items[0].price_data.unit_amount,amount);
  assert.equal(h.order.cell_payload.amount_minor,amount);assert.equal(h.order.cell_payload.payment_livemode,false);
  assert.match(params.integration_identifier,/^appicel_hosted_usd_[a-z]{8}$/);
  h.state.session.payment_status='paid';h.state.session.status='complete';
  assert.equal((await h.webhook()).data.status,'paid');assert.equal(h.state.refunds.length,0);
 }
 for(const plan of ['normal_free_1d','normal_30d','premium_30d','toString','__proto__']){const h=setup();h.body.planId=plan;assert.equal((await h.create()).status,400);assert.equal(h.state.rpc.length,0);}
});

test('a previous environment order is never used to create a new live or test session',async()=>{
 const h=setup();h.order.cell_payload.payment_livemode=true;
 const r=await h.create();assert.equal(r.status,409);assert.equal(r.data.code,'payment_environment_changed');assert.equal(h.state.creates.length,0);
});
