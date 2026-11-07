const {test}=require('node:test');
const assert=require('node:assert/strict');
const {safeFailure,stage}=require('../scripts/reservation-diagnostics.cjs');
test('safe diagnostics exclude arbitrary fields, messages, stack and unknown codes',async()=>{
 const secret='SECRET_SENTINEL';
 for(const code of ['28P01','CERT_HAS_EXPIRED','ENETUNREACH','ENOTFOUND',secret]){
  const e={code,message:secret,stack:secret,password:secret};
  const r=safeFailure('connect',e);
  assert.equal(JSON.stringify(r).includes(secret),false);
  assert.deepEqual(Object.keys(r),['stage','status','code']);
 }
 assert.equal(safeFailure('DNS',{code:'ECONNREFUSED'}).stage,'DNS');
 assert.equal(safeFailure('connect',{code:'28P01'}).stage,'authentication');
 assert.equal(safeFailure('connect',{code:'CERT_HAS_EXPIRED'}).stage,'TLS');
 assert.equal(safeFailure('DB-preconditions',{code:'42P01'}).stage,'DB-preconditions');
 await assert.rejects(stage('driver',()=>{throw new Error(secret);}),e=>{
  assert.equal(e.message.includes(secret),false);
  assert.deepEqual(e.safeDiagnostic,{stage:'driver',status:'FAIL',code:'UNCLASSIFIED'});return true;
 });
});
