export type DisplaySample={id?:string;target:string;observed_at:string;status:"ok"|"failed"|"unknown";reason:string;received_at?:string};
type Interval={start:number;end:number;reasons:string[]};
const MAX_GAP=10*60*1000;
function merge(intervals:Interval[]){
 const result:Interval[]=[];
 for(const current of intervals.sort((a,b)=>a.start-b.start)){const last=result.at(-1);if(last&&current.start<=last.end){last.end=Math.max(last.end,current.end);last.reasons=[...new Set([...last.reasons,...current.reasons])];}else result.push({...current});}return result;
}
export function summarizeDisplayEvidence(samples:DisplaySample[],cellId:string|null,from:string|null,to:string|null,now=Date.now()){
 const start=Date.parse(from||""),end=Math.min(Date.parse(to||""),now);
 if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)return {available:false,reason:"掲載期間の記録がありません。",failed:[],unknown:[],estimatedFailedMs:0,unknownMs:0,coveredMs:0,failedObservations:0};
 const valid=samples.filter(s=>Number.isFinite(Date.parse(s.observed_at))&&Date.parse(s.observed_at)<=now&&["ok","failed","unknown"].includes(s.status));
 const sites=valid.filter(s=>s.target==="site").sort((a,b)=>Date.parse(a.observed_at)-Date.parse(b.observed_at));
 const cells=valid.filter(s=>s.target==="cell:"+cellId).sort((a,b)=>Date.parse(a.observed_at)-Date.parse(b.observed_at));
 const failed:Interval[]=[],known:Interval[]=[];
 let cellIndex=-1;
 for(let i=0;i<sites.length-1;i++){
  const sample=sites[i],at=Date.parse(sample.observed_at),next=Date.parse(sites[i+1].observed_at);
  while(cellIndex+1<cells.length&&Date.parse(cells[cellIndex+1].observed_at)<=at)cellIndex++;
  const cell=cellIndex<0?null:cells[cellIndex],a=Math.max(start,at),b=Math.min(end,next);
  if(a>=b||next-at>MAX_GAP||next<=at)continue;
  const isFailed=sample.status==="failed"||cell?.status==="failed";
  if(isFailed){const interval={start:a,end:b,reasons:[sample.status==="failed"?sample.reason:cell!.reason]};failed.push(interval);known.push(interval);}
  else if(sample.status==="ok"&&cell?.status==="ok")known.push({start:a,end:b,reasons:[]});
 }
 const knownUnion=merge(known),unknown:Interval[]=[];let cursor=start;
 for(const interval of knownUnion){if(interval.start>cursor)unknown.push({start:cursor,end:interval.start,reasons:["no_evidence"]});cursor=Math.max(cursor,interval.end);}
 if(cursor<end)unknown.push({start:cursor,end,reasons:["no_evidence"]});
 const failedUnion=merge(failed),sum=(items:Interval[])=>items.reduce((n,r)=>n+r.end-r.start,0);
 return {available:true,start,end,failed:failedUnion,unknown,estimatedFailedMs:sum(failedUnion),unknownMs:sum(unknown),coveredMs:sum(knownUnion),
  failedObservations:valid.filter(s=>s.status==="failed"&&Date.parse(s.observed_at)>=start&&Date.parse(s.observed_at)<=end&&(s.target==="site"||s.target==="cell:"+cellId)).length,
  lastObservedAt:sites.at(-1)?.observed_at||null,
  note:"5分間隔の観測が次の観測まで続いたと仮定した推計です。記録なし・監視遅延は正常とみなしません。返金時間の自動確定ではありません。"};
}
export function estimatedRefundYen(amount:number,periodStart:string|null,periodEnd:string|null,failedMs:number){
 const total=Date.parse(periodEnd||"")-Date.parse(periodStart||"");
 return total>0&&Number.isSafeInteger(amount)&&amount>=0?Math.min(amount,Math.ceil(amount*Math.max(0,failedMs)/total)):null;
}
