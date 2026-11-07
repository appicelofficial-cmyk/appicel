'use strict';
const fs=require('node:fs');
const path=require('node:path');
const tls=require('node:tls');
const {X509Certificate}=require('node:crypto');
const assert=require('node:assert/strict');
function tlsOptions(cfg,configFile){
 const options={rejectUnauthorized:true,servername:cfg.host,
  // Bind identity verification to the allowlisted hostname, never an IP/alias.
  checkServerIdentity:(_hostname,cert)=>tls.checkServerIdentity(cfg.host,cert)};
 if(cfg.caFile!==undefined){
  const bytes=fs.readFileSync(path.resolve(path.dirname(path.resolve(configFile)),cfg.caFile));
  assert.ok(bytes.length>0 && bytes.length<=1024*1024);
  const text=bytes.toString('utf8');
  assert.ok(!text.includes('PRIVATE KEY'));
  const blocks=text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  // Dashboard downloads may be PEM or DER; never fetch certificates from the DB.
  const certs=blocks?blocks.map(pem=>new X509Certificate(pem)):[new X509Certificate(bytes)];
  if(blocks)assert.equal(text.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g,'').trim(),'');
  for(const cert of certs){
   assert.equal(cert.ca,true,'CA certificate required');
   assert.ok(Date.parse(cert.validFrom)<=Date.now() && Date.parse(cert.validTo)>Date.now(),'CA validity interval');
  }
  options.ca=certs.map(cert=>cert.toString());
 }
 // Validate parsing locally, with no socket or authentication.
 tls.createSecureContext(options);
 return options;
}
module.exports={tlsOptions};
