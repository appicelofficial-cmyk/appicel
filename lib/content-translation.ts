import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { LANGUAGES,type Locale } from "./i18n";
import { isActiveCell } from "./cell-expiry";
import type { TranslationItem } from "./public-translation-client";
export function translationConfigured(){
 const limit=Number(process.env.TRANSLATION_CHARACTER_BUDGET);
 return process.env.TRANSLATION_ENABLED==="1"&&Boolean(process.env.DEEPL_AUTH_KEY)&&Number.isInteger(limit)&&limit>0&&limit<=1000000;
}
export function validTranslationItem(item:unknown):item is TranslationItem {
 const i=item as TranslationItem;
 return Boolean(i&&typeof i.id==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(i.id)&&
  ((i.kind==="cell"&&(i.field==="title"||i.field==="description"))||(i.kind==="comment"&&i.field==="body")));
}
export async function translatePublicContent(items:TranslationItem[],locale:Locale){
 if(!translationConfigured())throw new Error("Translation disabled");
 const admin=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
 const commentIds=items.filter(i=>i.kind==="comment").map(i=>i.id);
 const comments=commentIds.length?await admin.from("comments").select("id,cell_id,body").in("id",commentIds):{data:[],error:null};
 if(comments.error)throw new Error("Comments unavailable");
 const ids=[...new Set([...items.filter(i=>i.kind==="cell").map(i=>i.id),...(comments.data||[]).map(c=>String(c.cell_id))])];
 const cells=await admin.from("cells").select("id,title,description,expires_at,comments_enabled").in("id",ids);
 if(cells.error)throw new Error("Posts unavailable");
 const active=new Map((cells.data||[]).filter(c=>isActiveCell(c)).map(c=>[String(c.id),c]));
 const sources=items.map(item=>{
  if(item.kind==="cell"){
   const cell=active.get(item.id);if(!cell)throw new Error("Post is not active");return String(cell[item.field as "title"|"description"]||"");
  }
  const comment=(comments.data||[]).find(c=>String(c.id)===item.id),parent=comment&&active.get(String(comment.cell_id));
  if(!comment||!parent||parent.comments_enabled===false)throw new Error("Comment is not public");return String(comment.body||"");
 });
 if(sources.some(s=>s.length>2000))throw new Error("Text too long");
 const key=(text:string)=>createHash("sha256").update(JSON.stringify(["v1",locale,text])).digest("hex");
 const unique=new Map(sources.filter(s=>s.trim()).map(s=>[key(s),s]));
 const claims=unique.size?await admin.rpc("claim_content_translations",{p_items:[...unique].map(([k,s])=>({key:k,characters:s.length})),p_limit:Number(process.env.TRANSLATION_CHARACTER_BUDGET)}):{data:[],error:null};
 if(claims.error||!Array.isArray(claims.data))throw new Error("Translation cache unavailable");
 const resolved=new Map<string,string>();
 for(const row of claims.data)if(row.status==="cached"&&typeof row.text==="string")resolved.set(row.key,row.text);
 const pending=claims.data.filter(row=>row.status==="claimed");
 if(pending.length){
  const secret=process.env.DEEPL_AUTH_KEY!;
  const host=secret.endsWith(":fx")?"https://api-free.deepl.com":"https://api.deepl.com";
  const response=await fetch(host+"/v2/translate",{method:"POST",headers:{"Authorization":`DeepL-Auth-Key ${secret}`,"Content-Type":"application/json"},
   body:JSON.stringify({text:pending.map(r=>unique.get(r.key)),target_lang:LANGUAGES.find(l=>l.code===locale)!.target}),signal:AbortSignal.timeout(10000),cache:"no-store",redirect:"error"});
  if(!response.ok)throw new Error("Provider unavailable");
  const data=await response.json();
  if(!Array.isArray(data.translations)||data.translations.length!==pending.length||data.translations.some((r:any)=>typeof r.text!=="string"||r.text.length>20000))throw new Error("Invalid provider response");
  const stored=pending.map((r,index)=>({key:r.key,token:r.token,text:data.translations[index].text}));
  const saved=await admin.rpc("store_content_translations",{p_items:stored});
  if(saved.error||saved.data!==true)throw new Error("Translation cache write failed");
  stored.forEach(r=>resolved.set(r.key,r.text));
 }
 return sources.map(source=>({source,text:source.trim()?resolved.get(key(source))??source:source,status:!source.trim()||resolved.has(key(source))?"translated":"unavailable"}));
}
