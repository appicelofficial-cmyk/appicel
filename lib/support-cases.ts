import Stripe from 'stripe';
import {stripeClient,stripeSecretKey} from './stripe-config';
import {parseMoneyInput} from './money';
import {supportAdmin} from "./support-auth";
import {summarizeDisplayEvidence,estimatedRefundYen} from "./display-evidence";
export function supportServices(){const key=stripeSecretKey();if(!key)throw Error("Support unavailable");return {admin:supportAdmin(),stripe:stripeClient()};}
export function validSupportIdentifier(id:unknown){return typeof id==="string"&&id.length<=200&&/^(cs_(test_|live_)?[A-Za-z0-9]{8,}|pi_[A-Za-z0-9]{8,}|[0-9a-f]{8}-[0-9a-f-]{27,}|[1-9][0-9]{0,18})$/i.test(id);}
function orderId(session:Stripe.Checkout.Session){const id=session.metadata?.orderId;return id&&id.length<=128&&session.client_reference_id===id?id:null;}
function sessionSummary(s:Stripe.Checkout.Session){return {sessionId:s.id,orderId:orderId(s),email:s.customer_details?.email||s.customer_email||null,amount:s.amount_total,currency:s.currency,paymentStatus:s.payment_status,sessionStatus:s.status,createdAt:new Date(s.created*1000).toISOString(),livemode:s.livemode,paymentIntent:typeof s.payment_intent==="string"?s.payment_intent:s.payment_intent?.id||null};}
async function details(admin:ReturnType<typeof supportAdmin>,ids:string[]){if(!ids.length)return [];const r=await admin.rpc("support_order_details",{p_order_ids:ids});if(r.error||!Array.isArray(r.data))throw Error("History unavailable");return r.data;}
function dateRange(value:unknown){
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||new Date(value+"T00:00:00Z").toISOString().slice(0,10)!==value)throw Error("Invalid date");
 const day=Date.parse(value+"T00:00:00+09:00")/1000;return {gte:day-86400,lt:day+2*86400};
}
export async function searchSupportCases(input:Record<string,unknown>,services=supportServices()){
 const {admin,stripe}=services;
 if(input.identifier){
  if(!validSupportIdentifier(input.identifier))throw Error("Invalid identifier");
  const id=String(input.identifier);let sessions:Stripe.Checkout.Session[]=[];
  if(id.startsWith("cs_"))sessions=[await stripe.checkout.sessions.retrieve(id)];
  else if(id.startsWith("pi_"))sessions=(await stripe.checkout.sessions.list({payment_intent:id,limit:30})).data;
  else {const found=await details(admin,[id]);const h=found[0];const sessionId=h?.current?.stripe_session_id||h?.history?.stripe_session_id;
   if(!sessionId)return {matches:h?[{payment:null,order:h}]:[],truncated:false};sessions=[await stripe.checkout.sessions.retrieve(sessionId)];}
  const ours=sessions.filter(s=>orderId(s)),rows=await details(admin,ours.map(s=>orderId(s)!));
  return {matches:ours.map(s=>({payment:sessionSummary(s),order:rows.find(r=>r.order_id===orderId(s))||null})),truncated:false};
 }
 if(typeof input.email!=="string"||input.email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(input.email))throw Error("Invalid email");
 const email=input.email.trim(),created=dateRange(input.date);
 const currency=input.currency??"jpy";
 const amount=input.amount===undefined||input.amount===""?null:parseMoneyInput(input.amount,currency);
 if(amount!==null&&(!Number.isSafeInteger(amount)||amount<0||amount>100000000))throw Error("Invalid amount");
 let cursor:string|undefined,truncated=false;const matches:Stripe.Checkout.Session[]=[];
 for(let page=0;page<5;page++){
  const result=await stripe.checkout.sessions.list({customer_details:{email},created,limit:100,...(cursor?{starting_after:cursor}:{})});
  for(const s of result.data){const actual=s.customer_details?.email||s.customer_email||"";
   if(orderId(s)&&actual.toLowerCase()===email.toLowerCase()&&(amount===null||(s.amount_total===amount&&s.currency===currency)))matches.push(s);
  }
  if(matches.length>=30){truncated=result.has_more||matches.length>30;break;}
  if(!result.has_more)break;
  if(!result.data.length)throw Error("Invalid Stripe pagination");cursor=result.data.at(-1)!.id;if(page===4)truncated=true;
 }
 const selected=matches.slice(0,30),rows=await details(admin,selected.map(s=>orderId(s)!));
 return {matches:selected.map(s=>({payment:sessionSummary(s),order:rows.find(r=>r.order_id===orderId(s))||null})),truncated};
}
export async function supportCase(sessionId:string,services=supportServices()){
 if(!/^cs_[A-Za-z0-9_]{8,200}$/.test(sessionId))throw Error("Invalid session");
 const {admin,stripe}=services,session=await stripe.checkout.sessions.retrieve(sessionId),id=orderId(session);
 if(!id)throw Error("Order mismatch");
 const rows=await details(admin,[id]),order=rows[0];
 if(!order)throw Error("History unavailable");
 const storedSession=order.current?.stripe_session_id||order.history?.stripe_session_id;
 if(storedSession&&storedSession!==session.id)throw Error("Session mismatch");
 const evidence=await admin.rpc("support_case_evidence",{p_order_id:id});if(evidence.error||!evidence.data)throw Error("Evidence unavailable");
 const payment=sessionSummary(session),refunds=[];let truncated=false;
 if(payment.paymentIntent){const result=await stripe.refunds.list({payment_intent:payment.paymentIntent,limit:100});truncated=result.has_more;
  for(const r of result.data)refunds.push({id:r.id,amount:r.amount,currency:r.currency,status:r.status,createdAt:new Date(r.created*1000).toISOString(),failureReason:r.failure_reason||null});}
 const h=order.history,display=summarizeDisplayEvidence(evidence.data.observations||[],h?.cell_id||null,h?.publication_start||null,h?.publication_end||null);
 const refunded=refunds.filter(r=>r.status==="succeeded").reduce((sum,r)=>sum+r.amount,0),pending=refunds.filter(r=>r.status==="pending"||r.status==="requires_action").reduce((sum,r)=>sum+r.amount,0);
 return {payment,order,monitor:evidence.data.monitor,events:evidence.data.events||[],observations:evidence.data.observations||[],display,
  refunds,refundsTruncated:truncated,refunded,pendingRefund:pending,
  estimatedRefund:["usd","jpy"].includes(payment.currency||"")&&display.available&&(display.estimatedFailedMs>0||display.unknownMs===0)?estimatedRefundYen(payment.amount||0,h?.publication_start,h?.publication_end,display.estimatedFailedMs):null,
  dashboardUrl:`https://dashboard.stripe.com/${payment.livemode?"":"test/"}payments/${payment.paymentIntent||payment.sessionId}`,
  readOnly:true};
}
