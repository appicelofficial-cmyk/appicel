'use strict';
const https=require('node:https');
const {diagnoseField}=require('./sandbox-guard.cjs');
function validate(input,report=()=>{}){
 const check=(stage,ok)=>{report(stage,ok);if(!ok)throw Error('invalid_input');};
 check('json_structure',!!input&&typeof input==='object'&&!Array.isArray(input)&&
  Object.keys(input).sort().join(',')==='ids,key');
 check('ids_array',Array.isArray(input.ids));
 check('ids_count',input.ids.length===7);
 check('ids_unique',new Set(input.ids).size===7);
 check('ids_format',input.ids.every(id=>typeof id==='string'&&/^cs_test_[A-Za-z0-9]{1,58}$/.test(id)));
 check('key_format',diagnoseField({STRIPE_SECRET_KEY:input.key},'STRIPE_SECRET_KEY')===null);
}
function decodeInput(bytes,report=()=>{}){
 report('stdin_size',bytes.length<=16384);if(bytes.length>16384)throw Error('invalid_input');
 let text;
 try{text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);report('stdin_utf8',true);}
 catch{report('stdin_utf8',false);throw Error('invalid_input');}
 // Accept one UTF-8 BOM from legacy Windows StreamWriter, never UTF-16.
 report('stdin_bom_absent',!text.startsWith('\uFEFF'));
 if(text.startsWith('\uFEFF'))text=text.slice(1);
 let input;try{input=JSON.parse(text);report('json_parse',true);}
 catch{report('json_parse',false);throw Error('invalid_input');}
 validate(input,report);return input;
}
// No SDK configuration, proxies, redirects, retries, mutation endpoints or env keys.
function getSession(id,key){
 return new Promise((resolve,reject)=>{
  const request=https.request({hostname:'api.stripe.com',port:443,method:'GET',
   path:'/v1/checkout/sessions/'+id,headers:{Authorization:'Bearer '+key,Accept:'application/json'},
   rejectUnauthorized:true,agent:false},response=>{
    let body='',size=0;
    response.on('error',()=>reject(Error('communication_error')));
    response.on('data',chunk=>{size+=chunk.length;if(size>1024*1024){response.destroy();reject(Error('response_invalid'));}else body+=chunk.toString('utf8');});
    response.on('end',()=>resolve({statusCode:response.statusCode,body}));
   });
  request.setTimeout(15000,()=>request.destroy(Error('communication_error')));
  request.on('error',()=>reject(Error('communication_error')));request.end();
 });
}
const empty=(number,status)=>({number,status,payment_status:null,livemode:null,created_at:null,expires_at:null});
function time(value){
 if(!Number.isSafeInteger(value)||value<0||value>253402300799)throw Error('response_invalid');
 return new Date(value*1000).toISOString();
}
function summarize(number,id,response){
 const code=response.statusCode;
 if(code===404)return empty(number,'現在のテストキーでは見つからない');
 if(code===401)return empty(number,'authentication_error');
 if(code===403)return empty(number,'permission_error');
 if(code===429)return empty(number,'rate_limited');
 if(code>=500&&code<=599)return empty(number,'stripe_server_error');
 if(code!==200)return empty(number,'unexpected_http_error');
 try {
  const session=JSON.parse(response.body);
  if(session.id!==id||session.object!=='checkout.session'||session.livemode!==false||
   !['open','complete','expired'].includes(session.status)||
   !['paid','unpaid','no_payment_required'].includes(session.payment_status))throw Error();
  return {number,status:session.status,payment_status:session.payment_status,livemode:false,
   created_at:time(session.created),expires_at:time(session.expires_at)};
 }catch{return empty(number,'response_invalid');}
}
async function inspect(input,transport=getSession){
 validate(input);const rows=[];
 for(const [index,id] of input.ids.entries()){
  try{rows.push(summarize(index+1,id,await transport(id,input.key)));}
  catch{rows.push(empty(index+1,'communication_error'));}
 }
 return rows;
}
async function main(){
 const diagnostic=process.argv.length===3&&process.argv[2]==='--diagnose';
 const report=diagnostic?(stage,ok)=>console.log(stage+' '+(ok?'PASS':'FAIL')):()=>{};
 try{
  if(process.argv.length>2&&!diagnostic)throw Error();
  const chunks=[];let size=0;
  for await(const chunk of process.stdin){const bytes=Buffer.from(chunk);size+=bytes.length;
   if(size>16384){report('stdin_size',false);throw Error();}chunks.push(bytes);}
  const input=decodeInput(Buffer.concat(chunks),report);
  if(diagnostic)return; // No transport is reachable in diagnostic mode.
  const rows=await inspect(input);
  for(const row of rows)console.log(JSON.stringify(row));
 }catch{if(!diagnostic)console.log(JSON.stringify(empty(0,'input_or_configuration_error')));process.exitCode=1;}
}
if(require.main===module)main();
module.exports={inspect,summarize,getSession,decodeInput};
