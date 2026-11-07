'use strict';
const dns = require('node:dns').promises;
const net = require('node:net');
const CODES = new Set(['ENODATA','ENOTFOUND','ETIMEOUT','ESERVFAIL','EREFUSED',
 'ENETUNREACH','EHOSTUNREACH','ECONNREFUSED','ETIMEDOUT','ECONNRESET','EACCES',
 'CERT_HAS_EXPIRED','CERT_NOT_YET_VALID','DEPTH_ZERO_SELF_SIGNED_CERT',
 'SELF_SIGNED_CERT_IN_CHAIN','UNABLE_TO_VERIFY_LEAF_SIGNATURE','UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
 'ERR_TLS_CERT_ALTNAME_INVALID','ERR_SSL_WRONG_VERSION_NUMBER',
 '28P01','28000','42501','42P01','42703','3D000','53300','57P03']);
function safeFailure(stage,e) {
 const code=CODES.has(e?.code)?e.code:'UNCLASSIFIED';
 if(stage==='DNS')return {stage,status:'FAIL',code};
 if(['28P01','28000'].includes(code))stage='authentication';
 else if(code.startsWith('CERT_')||code.includes('SELF_SIGNED')||code.includes('CERTIFICATE')||code.startsWith('UNABLE_')||code.startsWith('ERR_TLS')||code.startsWith('ERR_SSL'))stage='TLS';
 else if(['ENOTFOUND','ENODATA','ETIMEOUT','ESERVFAIL','EREFUSED'].includes(code))stage='DNS';
 else if(['ENETUNREACH','EHOSTUNREACH','ECONNREFUSED','ETIMEDOUT','ECONNRESET','EACCES'].includes(code))stage='TCP';
 return {stage,status:'FAIL',code};
}
function report(x){console.log(JSON.stringify(x));}
async function stage(name,fn){
 try{const r=await fn();report({stage:name,status:'PASS'});return r;}
 catch(e){const err=new Error('safe diagnostic failure');err.safeDiagnostic=e.safeDiagnostic||safeFailure(name,e);throw err;}
}
async function network(cfg){
 const results=await Promise.all([4,6].map(async family=>{
  let addresses;
  let timer;
  try{
   // Use the OS lookup path used by pg/net, including the machine's resolver policy.
   addresses=(await Promise.race([dns.lookup(cfg.host,{family,all:true}),new Promise((_,reject)=>{
    timer=setTimeout(()=>{const e=new Error('timeout');e.code='ETIMEOUT';reject(e);},5000);
   })])).map(r=>r.address);
   report({stage:'DNS',family,status:'PASS',addressCount:addresses.length});
  }
  catch(e){report({...safeFailure('DNS',e),family});return false;}
  finally{clearTimeout(timer);}
  const outcomes=await Promise.all(addresses.map(host=>new Promise(resolve=>{
   const socket=net.createConnection({host,port:cfg.port,family});let done=false;
   const finish=r=>{if(done)return;done=true;socket.destroy();report({...r,family});resolve(r.status==='PASS');};
   socket.setTimeout(5000,()=>finish({stage:'TCP',status:'FAIL',code:'ETIMEDOUT'}));
   socket.once('connect',()=>finish({stage:'TCP',status:'PASS'}));
   socket.once('error',e=>finish(safeFailure('TCP',e)));
  })));
  return outcomes.some(Boolean);
 }));
 if(!results.some(Boolean)){const e=new Error('network unavailable');e.safeDiagnostic={stage:'network',status:'FAIL',code:'NO_REACHABLE_ADDRESS'};throw e;}
}
module.exports={safeFailure,report,stage,network};
