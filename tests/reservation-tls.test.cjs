const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const tls=require('node:tls');
const {X509Certificate}=require('node:crypto');
const {tlsOptions}=require('../scripts/reservation-tls.cjs');
const {loadConfig}=require('../scripts/reservation-concurrency.cjs');
test('offline CA configuration preserves chain and allowlisted hostname validation',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'appicel-ca-'));
 const configFile=path.join(dir,'target.json');
 const host='db.axvkqoehexqjfwapnfwt.supabase.co';
 const cfg={projectName:'appicel-test',projectRef:'axvkqoehexqjfwapnfwt',host,port:5432,database:'postgres',user:'postgres',
  allowedTarget:`appicel-test:axvkqoehexqjfwapnfwt:${host}:5432/postgres`,caFile:'root.crt'};
 try{
  fs.writeFileSync(configFile,JSON.stringify(cfg));assert.deepEqual(loadConfig(configFile),cfg);
  assert.throws(()=>tlsOptions(cfg,configFile)); // Missing CA must not fall back.
  fs.writeFileSync(path.join(dir,'root.crt'),'not a certificate');assert.throws(()=>tlsOptions(cfg,configFile));
  const pem=tls.rootCertificates.find(p=>{const c=new X509Certificate(p);return c.ca && Date.parse(c.validFrom)<Date.now() && Date.parse(c.validTo)>Date.now();});
  assert.ok(pem);fs.writeFileSync(path.join(dir,'root.crt'),pem);
  const options=tlsOptions(cfg,configFile);
  assert.equal(options.rejectUnauthorized,true);assert.equal(options.servername,host);
  assert.deepEqual(options.ca,[new X509Certificate(pem).toString()]);
  assert.equal(options.checkServerIdentity('ignored',{subjectaltname:`DNS:${host}`}),undefined);
  assert.equal(options.checkServerIdentity('unrelated.invalid',{subjectaltname:'DNS:unrelated.invalid'}).code,'ERR_TLS_CERT_ALTNAME_INVALID');
  // DER dashboard download is converted to PEM without fetching any certificate.
  fs.writeFileSync(path.join(dir,'root.crt'),new X509Certificate(pem).raw);
  assert.deepEqual(tlsOptions(cfg,configFile).ca,options.ca);
  fs.writeFileSync(path.join(dir,'root.crt'),pem+'\n-----BEGIN PRIVATE KEY-----\ninvalid');
  assert.throws(()=>tlsOptions(cfg,configFile));
  for(const caFile of ['',null,false,'https://example.invalid/root.crt']){
   fs.writeFileSync(configFile,JSON.stringify({...cfg,caFile}));assert.throws(()=>loadConfig(configFile));
  }
 }finally{fs.rmSync(dir,{recursive:true});}
});
