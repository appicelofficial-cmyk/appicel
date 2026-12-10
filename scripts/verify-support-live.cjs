'use strict';
// Existing test orders only. No order, payment, refund, monitor token or observation writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const guard=require('./sandbox-support/sandbox-guard.cjs');
async function main(){
 let stage='configuration';
 try{
  const file=process.argv[2];if(!file)throw Error();
  const settings=JSON.parse(fs.readFileSync(path.resolve(file),'utf8').replace(/^\uFEFF/,''));guard.validateSettings(settings);
  const env={...guard.osEnvironment(process.env),...settings,NODE_ENV:'development',NEXT_PUBLIC_SUPABASE_URL:guard.URL,APPICEL_ISOLATED_SANDBOX:'1'};
  const admin=require('@supabase/supabase-js').createClient(guard.URL,settings.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const anon=require('@supabase/supabase-js').createClient(guard.URL,settings.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const stripe=new(require('stripe'))(settings.STRIPE_SECRET_KEY,{timeout:10000,maxNetworkRetries:0});
  const report={project:guard.REF,readOnly:true,checkedAt:new Date().toISOString()};
  stage='schema';const schema=await fetch(guard.URL+'/rest/v1/',{headers:{apikey:settings.SUPABASE_SERVICE_ROLE_KEY,Authorization:'Bearer '+settings.SUPABASE_SERVICE_ROLE_KEY},signal:AbortSignal.timeout(15000)});if(!schema.ok)throw Error();const spec=await schema.json();
  const names=['support_monitor_settings','support_configure_monitor','support_monitor_manifest','support_record_observations','support_order_details','support_case_evidence','consume_support_login_attempt'];
  report.rpcsPresent=names.every(n=>spec.paths?.['/rpc/'+n]);assert.equal(report.rpcsPresent,true);
  stage='monitor-settings';const monitor=await admin.rpc('support_monitor_settings');assert.equal(monitor.error,null);assert.ok(monitor.data);report.monitorConfigured=Boolean(monitor.data.configured);report.monitorHasObservations=Boolean(monitor.data.last_observed_at);
  stage='anonymous-access';for(const [name,args] of [['support_monitor_settings',{}],['support_order_details',{p_order_ids:[]}],['support_case_evidence',{p_order_id:'support-readonly-probe'}]]){const r=await anon.rpc(name,args);assert.ok(r.error);assert.equal(r.data,null);}report.anonymousCaseAccessDenied=true;
  const denied=await anon.rpc('support_monitor_manifest',{p_token:'invalid-readonly-test-token'});assert.ok(denied.error);assert.equal(denied.data,null);report.monitorTokenRequired=true;
  stage='stripe-test';assert.equal((await stripe.balance.retrieve()).livemode,false);
  const sessions=await stripe.checkout.sessions.list({status:'complete',limit:100});
  const paid=sessions.data.filter(s=>s.payment_status==='paid'&&s.livemode===false&&s.metadata?.orderId&&s.client_reference_id===s.metadata.orderId).slice(0,5);assert.ok(paid.length,'No paid test orders');
  const load=require('../tests/helpers/load-video-ts.cjs')({}, {process:{env}}),cases=load('lib/support-cases.ts');
  stage='existing-case-read';const summaries=[];
  for(const s of paid){const result=await cases.supportCase(s.id,{admin,stripe});assert.equal(result.readOnly,true);assert.equal(result.payment.livemode,false);assert.equal(result.payment.paymentStatus,'paid');assert.equal(result.order.order_id,s.metadata.orderId);assert.ok(result.order.history);assert.equal(result.order.history.stripe_session_id,s.id);
   assert.ok(Array.isArray(result.events)&&Array.isArray(result.refunds));if(!result.display.available)assert.equal(result.estimatedRefund,null);
   summaries.push({paymentMatched:true,orderStatus:result.order.history.status,historySource:result.order.history.source,periodAvailable:Boolean(result.display.available),currentPostPresent:Boolean(result.order.cell),observations:result.observations.length,refundRows:result.refunds.length,unknownMs:result.display.unknownMs});
  }
  report.cases=summaries;report.existingCasesMatched=summaries.length;report.adminLoginConfigured=settings.ADMIN_DELETE_KEY.length>=16;
  const out=path.resolve('review-artifacts/support-live');fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'read-only-evidence.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }catch{console.error('Support read-only verification failed at '+stage+' (values suppressed).');process.exitCode=1;}
}
main();
