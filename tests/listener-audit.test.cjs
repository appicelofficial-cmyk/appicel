const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createListenerAudit}=require('../scripts/sandbox-support/listener-audit.cjs');
test('split streams, ANSI, interleaved events and duplicate delivery retain only allowlisted fields',()=>{
 const logs=[];const feed=createListenerAudit(line=>logs.push(JSON.parse(line)));
 feed('stdout','secret Cookie body whsec_synthetic\n--> checkout.session.com');
 feed('stderr','--> checkout.session.expired [evt_second]\n');
 feed('stdout','pleted [evt_first]\n');
 feed('stderr','\x1b[32m<-- [503] POST http://localhost:3200/api/stripe-webhook [evt_second]\x1b[0m\n');
 feed('stdout','<-- [200] POST http://localhost:3200/api/stripe-webhook [evt_first]\n');
 assert.deepEqual(logs,[{source:'sandbox_listener',event_id:'evt_second',event_type:'checkout.session.expired',http_status:503},
 {source:'sandbox_listener',event_id:'evt_first',event_type:'checkout.session.completed',http_status:200}]);
 feed('stdout','--> checkout.session.completed [evt_first]\n<-- [200] POST http://localhost:3200/api/stripe-webhook [evt_first]\n');
 assert.equal(logs.length,3);
});
test('unmatched, malformed, other destinations and raw errors are never emitted',()=>{
 const logs=[];const feed=createListenerAudit(line=>logs.push(line));
 for(const text of ['<-- [200] POST http://localhost:3200/api/stripe-webhook [evt_unknown]',
  '--> customer.created [evt_other]', '--> checkout.session.completed [evt_valid]',
  '<-- [200] POST https://production.invalid/api/stripe-webhook [evt_valid]',
  '<-- [200] POST http://localhost:3200/api/stripe-webhook [evt_valid] secret',
  'error sk_test_synthetic whsec_synthetic Cookie private'])feed('stdout',text+'\n');
 assert.deepEqual(logs,[]);
});
