'use strict';
// Stdin only: no credentials in arguments, environment, output, or exception text.
const guard=require('./sandbox-guard.cjs');
let input='';
process.stdin.setEncoding('utf8');
process.stdin.on('data',chunk=>{input+=chunk;if(input.length>1024*1024){input='';process.exit(1);}});
process.stdin.on('error',()=>{process.exitCode=1;});
process.stdin.on('end',()=>{
 try{
  const settings=JSON.parse(input);input='';
  if(process.argv[2]==='--field'){
   const field=process.argv[3];
   if(!guard.FIELDS.slice(0,3).includes(field))throw new Error();
   const value=settings.value;
   const reason=guard.diagnoseField({[field]:value},field,false);
   let format='FAIL',project='BLOCKED',role='BLOCKED';
   if(field==='STRIPE_SECRET_KEY'){
    format=reason?'FAIL':'PASS';project='NOT_CHECKED_OFFLINE';role='NOT_APPLICABLE';
   }else if(!['string-required','legacy-jwt-format-required','jwt-payload-invalid'].includes(reason)){
    format='PASS';
    const payload=JSON.parse(Buffer.from(value.split('.')[1],'base64url').toString('utf8'));
    project=payload.ref===guard.REF?'PASS':'FAIL';
    role=payload.role===(field==='NEXT_PUBLIC_SUPABASE_ANON_KEY'?'anon':'service_role')?'PASS':'FAIL';
   }
   console.log(JSON.stringify({length:typeof value==='string'?value.length:0,format,project,role,valid:reason===null}));
   return;
  }
  for(const field of guard.FIELDS){
   const reason=guard.diagnoseField(settings,field,false);
   if(reason){console.log(`FAIL: ${field} / ${reason}`);process.exitCode=1;}
  }
  if(process.exitCode)return;
  guard.validateSettings(settings,false);
  console.log('PASS: candidate validated offline');
 }catch{console.log('FAIL: candidate configuration rejected');process.exitCode=1;}
});
