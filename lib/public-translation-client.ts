import { type Locale } from "./i18n";
export type TranslationItem = { kind:"cell"|"comment"; id:string; field:"title"|"description"|"body" };
type Job = { item:TranslationItem; source:string; locale:Locale; resolve:(text:string)=>void; reject:(error:Error)=>void };
const cache=new Map<string,string>();
let queue:Job[]=[],scheduled=false;
export function requestPublicTranslation(item:TranslationItem,source:string,locale:Locale):Promise<string> {
 const key=JSON.stringify([locale,item,source]);
 if(cache.has(key))return Promise.resolve(cache.get(key)!);
 return new Promise((resolve,reject)=>{
  queue.push({item,source,locale,resolve,reject});
  if(!scheduled){scheduled=true;queueMicrotask(()=>void flush());}
 });
}
async function flush(){
 scheduled=false;const pending=queue;queue=[];
 for(const locale of new Set(pending.map(j=>j.locale))){
  const jobs=pending.filter(j=>j.locale===locale);
  for(let i=0;i<jobs.length;i+=40){
   const chunk=jobs.slice(i,i+40);
   try{
    const response=await fetch("/api/translate-content",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({locale,items:chunk.map(j=>j.item)}),signal:AbortSignal.timeout(15000)});
    const data=await response.json();
    if(!response.ok||!Array.isArray(data.results)||data.results.length!==chunk.length)throw new Error("Translation unavailable");
    chunk.forEach((job,index)=>{
     const row=data.results[index];
     if(row?.source!==job.source||typeof row.text!=="string"||row.status!=="translated"){job.reject(new Error("Translation unavailable"));return;}
     if(cache.size>=1000)cache.delete(cache.keys().next().value!);
     cache.set(JSON.stringify([locale,job.item,job.source]),row.text);job.resolve(row.text);
    });
   }catch{chunk.forEach(j=>j.reject(new Error("Translation unavailable")));}
  }
 }
}
