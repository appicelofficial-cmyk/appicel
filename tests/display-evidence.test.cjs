const {test}=require('node:test'),assert=require('node:assert/strict');
const {summarizeDisplayEvidence:summarize,estimatedRefundYen}=require('./helpers/load-video-ts.cjs')()('lib/display-evidence.ts');
const start=Date.parse('2026-12-10T00:00:00Z'),at=m=>new Date(start+m*60000).toISOString();
const sample=(target,status,m,reason=status==='failed'?'image_http':'healthy')=>({target,status,observed_at:at(m),reason});
test('sampling unions site and cell failures without double-counting; absent observations remain unknown',()=>{
 const samples=[sample('site','ok',0),sample('cell:a','ok',0),sample('site','failed',5,'site_http'),sample('cell:a','failed',5),sample('site','ok',10),sample('site','ok',15),sample('cell:a','ok',15),sample('site','ok',20)];
 const r=summarize(samples,'a',at(0),at(25),start+25*60000);
 assert.equal(r.estimatedFailedMs,10*60000);assert.equal(r.unknownMs,5*60000);assert.equal(r.coveredMs,20*60000);assert.equal(r.failed.length,1);
 assert.equal(estimatedRefundYen(250,at(0),at(24*60),6*3600000),63);
 assert.equal(estimatedRefundYen(250,at(0),at(24*60),999*3600000),250);
});
test('long monitor gaps, no target evidence and missing history never become healthy zero-downtime proof',()=>{
 let r=summarize([sample('site','ok',0),sample('cell:a','ok',0),sample('site','ok',20)],'a',at(0),at(25),start+25*60000);assert.equal(r.unknownMs,25*60000);
 r=summarize([sample('site','ok',0),sample('site','ok',5)],'missing',at(0),at(5),start+5*60000);assert.equal(r.unknownMs,5*60000);
 assert.equal(summarize([],'a',null,null).available,false);
 r=summarize([sample('site','failed',0),sample('site','ok',5)],'a',at(2),at(4),start+10*60000);assert.equal(r.estimatedFailedMs,2*60000);
});
