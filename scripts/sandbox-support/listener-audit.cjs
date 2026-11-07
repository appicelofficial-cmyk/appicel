'use strict';
// Parse complete CLI lines; never forward raw text, URLs, or error details.
function createListenerAudit(emit) {
 const pending=new Map();
 const streams={stdout:'',stderr:''};
 const target='http://localhost:3200/api/stripe-webhook';
 const types=new Set(['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired']);
 function line(raw){
  const value=raw.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'');
  const received=value.match(/-->\s+(checkout\.session\.[a-z_]+)\s+\[(evt_[A-Za-z0-9]{1,200})\]\s*$/);
  if(received&&types.has(received[1])){
   if(pending.size>=1000)pending.delete(pending.keys().next().value);
   pending.set(received[2],received[1]);return;
  }
  const response=value.match(/<--\s+\[([1-5][0-9]{2})\]\s+POST\s+(http:\/\/localhost:3200\/api\/stripe-webhook)\s+\[(evt_[A-Za-z0-9]{1,200})\]\s*$/);
  if(!response||response[2]!==target||!pending.has(response[3]))return;
  const record={source:'sandbox_listener',event_id:response[3],event_type:pending.get(response[3]),http_status:Number(response[1])};
  pending.delete(response[3]);emit(JSON.stringify(record));
 }
 return (stream,chunk)=>{
  if(!Object.hasOwn(streams,stream))return;
  const parts=(streams[stream]+chunk.toString()).split(/\r?\n/);
  streams[stream]=parts.pop();
  for(const part of parts)if(part.length<=4096)line(part);
  if(streams[stream].length>4096)streams[stream]='';
 };
}
module.exports={createListenerAudit};
