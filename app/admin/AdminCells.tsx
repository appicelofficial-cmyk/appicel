"use client";
import {useEffect,useRef,useState} from "react";

type Cell={id:string|number;x:number;y:number;title:string;created_at:string|null;expires_at:string;description?:string|null;image_url?:string|null};
const input="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 p-3 text-white";
const button="min-h-11 rounded-lg border border-zinc-600 px-4 py-2 disabled:opacity-50";
const time=(v:string)=>Date.parse(v.includes("T")&&!/(Z|[+-]\d{2}:\d{2})$/i.test(v)?v+"Z":v);
const when=(v:string|null)=>v&&Number.isFinite(time(v))?new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",dateStyle:"medium",timeStyle:"short"}).format(time(v)):"記録なし";

export default function AdminCells({active,onSessionExpired}:{active:boolean;onSessionExpired:()=>void}){
 const [cells,setCells]=useState<Cell[]|null>(null),[query,setQuery]=useState(""),[scope,setScope]=useState("active"),[page,setPage]=useState(0),[now,setNow]=useState(0);
 const [selected,setSelected]=useState<Cell|null>(null),[token,setToken]=useState(""),[password,setPassword]=useState(""),[confirmation,setConfirmation]=useState("");
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const dialog=useRef<HTMLFormElement>(null),returnFocus=useRef<HTMLElement|null>(null);
 function clearTarget(){setSelected(null);setToken("");setPassword("");setConfirmation("");returnFocus.current?.focus();}
 async function call(body:unknown){
  const r=await fetch("/api/support/cells",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),data=await r.json();
  if(data.code==="session_required"){clearTarget();setCells(null);onSessionExpired();}
  if(!r.ok)throw Error(data.error||"操作できませんでした。一覧を更新して確認してください。");return data;
 }
 async function refresh(){setBusy(true);setError("");clearTarget();try{const r=await call({action:"list"});setCells(r.cells);setNow(Date.parse(r.server_now));setPage(0);}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{if(active&&cells===null)void refresh();if(!active){clearTarget();setError("");setNotice("");}},[active]); // No credentials persist across management tabs.
 useEffect(()=>{const clear=()=>setPassword("");window.addEventListener("blur",clear);return()=>window.removeEventListener("blur",clear);},[]);
 async function preview(cell:Cell){setBusy(true);setError("");setNotice("");clearTarget();returnFocus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;try{const r=await call({action:"preview",cellId:cell.id});setSelected(r.cell);setToken(r.previewToken);}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function remove(e:React.FormEvent){
  e.preventDefault();if(!selected||!token||confirmation!==`削除 ${selected.x},${selected.y}`||!password)return;
  setBusy(true);setError("");setNotice("");const id=selected.id,key=password;setPassword("");
  try{await call({action:"delete",cellId:id,previewToken:token,adminKey:key});clearTarget();setCells(prev=>prev?.filter(c=>String(c.id)!==String(id))??null);setNotice("対象のセルを削除しました。返金は実行していません。必要な場合は決済・掲載照合で確認してください。");}
  catch(e:any){setError(e.message);}finally{setBusy(false);}
 }
 const filtered=(cells||[]).filter(c=>(scope==="all"||time(c.expires_at)>now)&&`${c.title} ${c.id} ${c.x},${c.y} (${c.x}, ${c.y})`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
 const pages=Math.max(1,Math.ceil(filtered.length/32)),current=Math.min(page,pages-1),visible=filtered.slice(current*32,(current+1)*32);
 return <section aria-label="セル管理" className="my-6 space-y-5">
  <div><h2 className="text-xl font-semibold">セル管理・削除</h2><p className="mt-2 text-sm leading-7 text-zinc-400">タイトル・座標・セル番号で探し、対象の内容を確認してから削除します。削除には、ログイン用とは別の既存の管理者削除用パスワードが必要です。</p></div>
  {error&&<p role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-4 text-sm">{error}</p>}
  {notice&&<p role="status" className="rounded-lg border border-emerald-800 bg-emerald-950/40 p-4 text-sm">{notice}</p>}
  <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto]">
   <label className="block space-y-2 text-sm"><span>タイトル・座標・セル番号</span><input className={input} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} placeholder="例：投稿タイトル / 2,3"/></label>
   <label className="block space-y-2 text-sm"><span>表示するセル</span><select className={input} value={scope} onChange={e=>{setScope(e.target.value);setPage(0);}}><option value="active">掲載期間内</option><option value="all">期限終了を含む</option></select></label>
   <button className={`${button} self-end`} disabled={busy} onClick={refresh}>セル一覧を更新</button>
  </div>
  <p className="text-sm text-zinc-400">{cells===null?"一覧を取得しています…":`${filtered.length}件 ／ 新しい投稿から表示`}</p>
  <div className="space-y-3">{visible.map(c=><article key={c.id} className="flex min-w-0 flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 p-4"><div className="min-w-0 flex-1"><h3 className="break-words font-semibold">{c.title||"タイトルなし"}</h3><p className="mt-2 text-sm text-zinc-400">座標 ({c.x}, {c.y}) ／ {time(c.expires_at)>now?"掲載期間内":"期限終了"}</p><p className="mt-1 text-xs text-zinc-500">掲載期限：{when(c.expires_at)}</p><p className="mt-1 break-all text-xs text-zinc-500">セル番号：{c.id}</p></div><button className={button} disabled={busy} onClick={()=>preview(c)}>対象を確認</button></article>)}</div>
  {cells!==null&&!visible.length&&<p className="rounded-lg border border-zinc-800 p-5 text-sm">この条件に該当するセルはありません。</p>}
  {pages>1&&<nav aria-label="セル一覧のページ" className="flex items-center justify-between gap-3"><button className={button} disabled={busy||current===0} onClick={()=>setPage(current-1)}>前の32件</button><span className="text-sm">{current+1} / {pages}</span><button className={button} disabled={busy||current>=pages-1} onClick={()=>setPage(current+1)}>次の32件</button></nav>}
  {selected&&<div role="dialog" aria-modal="true" aria-labelledby="admin-cell-confirm-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
   <form ref={dialog} onSubmit={remove} onKeyDown={e=>{if(e.key==="Escape"&&!busy){e.preventDefault();clearTarget();}if(e.key==="Tab"){const fields=Array.from(dialog.current?.querySelectorAll<HTMLElement>('input, button, select, textarea, a[href]')||[]).filter(el=>!el.hasAttribute('disabled')&&el.offsetParent!==null),first=fields[0],last=fields[fields.length-1];if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}}} className="max-h-[90dvh] w-full max-w-xl space-y-4 overflow-y-auto rounded-xl border border-red-900 bg-zinc-950 p-5">
    <h2 id="admin-cell-confirm-title" className="text-lg font-semibold">削除する対象を確認</h2>
    <dl className="space-y-2 break-words text-sm"><dt className="text-zinc-400">タイトル・座標</dt><dd>{selected.title} ／ ({selected.x}, {selected.y})</dd><dt className="text-zinc-400">内容</dt><dd className="max-h-32 overflow-y-auto whitespace-pre-wrap">{selected.description||"本文なし"}</dd><dt className="text-zinc-400">作成日時・掲載期限</dt><dd>{when(selected.created_at)} ～ {when(selected.expires_at)}</dd><dt className="text-zinc-400">セル番号</dt><dd className="break-all">{selected.id}</dd></dl>
    <p className="rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm leading-6 text-red-200">削除すると盤面から掲載が消え、この画面から元には戻せません。関連するコメント等も削除される場合があります。注文・決済の自動返金や、保存画像・動画の実体の削除は行いません。</p>
    <label className="block space-y-2 text-sm"><span>確認文字列：削除 {selected.x},{selected.y}</span><input autoFocus required className={input} autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
    <label className="block space-y-2 text-sm"><span>管理者削除用パスワード</span><input required type="password" autoComplete="current-password" className={input} value={password} onChange={e=>setPassword(e.target.value)}/></label>
    {error&&<p role="alert" className="text-sm text-red-300">{error}</p>}
    <div className="flex flex-wrap justify-end gap-3"><button type="button" disabled={busy} className={button} onClick={clearTarget}>キャンセル</button><button disabled={busy||!password||confirmation!==`削除 ${selected.x},${selected.y}`} className={`${button} border-red-700 bg-red-950 text-red-100`}>{busy?"確認・削除中…":"このセルを削除する"}</button></div>
   </form>
  </div>}
 </section>;
}
