import {businessField} from "../../lib/business-information";

function inline(text:string,blankLabel:string){
 return text.split(/(【[^】]*】|\*\*[^*]+\*\*)/g).map((part,i)=>{
  if(part.startsWith("【")){const value=businessField(part);return (value&&part.includes("メールアドレス")?<a key={i} href={`mailto:${value}`} className="break-all underline">{value}</a>:value)||<span key={i} data-unfilled-business-field="true" aria-label={blankLabel} className="inline-block min-h-5 min-w-20 border-b border-zinc-600 align-baseline"/>;}
  if(part.startsWith("**"))return <strong key={i}>{part.slice(2,-2)}</strong>;
  return part;
 });
}
// A small renderer for our checked-in copy only. React escapes all text; this
// accepts neither HTML nor public posts, and never uses dangerouslySetInnerHTML.
export default function LegalDocument({text,blankLabel}:{text:string;blankLabel:string}){
 const blocks=text.split(/\n\s*\n/).filter(Boolean);
 return <div lang="ja" dir="ltr" className="space-y-5 text-start text-sm leading-7 text-zinc-300">{blocks.map((block,index)=>{
  if(block==="---")return null;
  if(block.startsWith("|")){
   const rows=block.split("\n").filter(line=>!/^\|[\s:|\-]+\|$/.test(line)).map(line=>line.split("|").slice(1,-1).map(s=>s.trim()));
   return <div key={index} className="overflow-x-auto"><table className="w-full border-collapse text-start"><thead><tr>{rows[0].map((cell,i)=><th key={i} className="border border-zinc-700 p-3 text-start">{inline(cell,blankLabel)}</th>)}</tr></thead><tbody>{rows.slice(1).map((row,r)=><tr key={r}>{row.map((cell,c)=><td key={c} className="min-w-28 border border-zinc-700 p-3 align-top">{inline(cell,blankLabel)}</td>)}</tr>)}</tbody></table></div>;
  }
  if(/^\*\*[^\n]+\*\*$/.test(block))return <h2 key={index} className="pt-4 text-lg font-bold text-white">{inline(block,blankLabel)}</h2>;
  if(block.startsWith("- "))return <ul key={index} className="list-disc space-y-2 ps-5">{block.split("\n").map((line,i)=><li key={i}>{inline(line.replace(/^- /,""),blankLabel)}</li>)}</ul>;
  return <p key={index} className="whitespace-pre-line">{inline(block,blankLabel)}</p>;
 })}</div>;
}
