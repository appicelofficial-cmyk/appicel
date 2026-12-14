"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import AnnouncementBar from "../components/AnnouncementBar";
import {ANNOUNCEMENT_MAX_CHARACTERS,isAnnouncementState,validateAnnouncement,type AnnouncementState} from "../../lib/site-announcement";
const button="min-h-11 rounded-lg border border-zinc-600 px-4 py-2 text-sm disabled:opacity-40";
const when=(value:string)=>new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
export default function AdminAnnouncement({active,onExpired}:{active:boolean;onExpired:()=>void}){
 const [state,setState]=useState<AnnouncementState|null>(null),[draft,setDraft]=useState(""),[enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const started=useRef(false),locked=useRef(false),alive=useRef(true),requests=useRef(new Set<AbortController>()),expired=useRef(onExpired);
 useEffect(()=>{expired.current=onExpired;},[onExpired]);
 const dirty=Boolean(state&&(draft!==state.message||enabled!==state.enabled)),checked=validateAnnouncement(draft,enabled);
 useEffect(()=>{alive.current=true;const controllers=requests.current;return()=>{alive.current=false;for(const controller of controllers)controller.abort();};},[]);
 useEffect(()=>{if(!dirty)return;const guard=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};window.addEventListener("beforeunload",guard);return()=>window.removeEventListener("beforeunload",guard);},[dirty]);
 const adopt=useCallback((next:AnnouncementState)=>{setState(next);setDraft(next.message);setEnabled(next.enabled);},[]);
 const api=useCallback(async(body?:unknown)=>{
  const controller=new AbortController();requests.current.add(controller);
  try{
   const response=await fetch("/api/support/announcement",{method:body===undefined?"GET":"POST",cache:"no-store",signal:controller.signal,...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
   if(response.status===401){if(alive.current)expired.current();throw Error("管理者ログインが必要です。");}
   let data;try{data=await response.json();}catch{throw Error("応答を確認できません。最新の内容を読み直してください。");}
   if(!response.ok)throw Error(typeof data?.error==="string"?data.error:"操作を完了できません。");
   if(!isAnnouncementState(data))throw Error("お知らせの情報を確認できません。");return data;
  }finally{requests.current.delete(controller);}
 },[]);
 const load=useCallback(async()=>{if(locked.current)return;locked.current=true;setBusy(true);setError("");setNotice("");try{const result=await api();if(alive.current)adopt(result);}catch(e){if(alive.current)setError(e instanceof Error?e.message:"取得できませんでした。");}finally{locked.current=false;if(alive.current)setBusy(false);}},[api,adopt]);
 useEffect(()=>{if(!active||started.current)return;started.current=true;void load();},[active,load]);
 async function reload(){if(dirty&&!window.confirm("保存していない入力を破棄して、最新の内容を読み直しますか？"))return;await load();}
 async function save(e:React.FormEvent){
  e.preventDefault();if(locked.current||!state)return;if(!checked.ok){setError(checked.error);return;}
  locked.current=true;setBusy(true);setError("");setNotice("");
  try{const result=await api({version:state.version,message:checked.message,enabled});if(alive.current){adopt(result);setNotice("保存しました。表示中のページにも通常1分程度で反映されます。");}}
  catch(e){if(alive.current)setError(e instanceof Error?e.message:"保存結果を確認できません。");}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 }
 return <section hidden={!active} data-testid="admin-announcement" className="space-y-5 rounded-xl border border-zinc-800 p-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">お知らせ管理</h2><button type="button" disabled={busy} onClick={()=>void reload()} className={button}>最新の内容を読み直す</button></div>
  <p className="text-sm leading-7 text-zinc-400">サイト上部に流す文章を入力します。保存後の再公開は不要です。本文は入力した原文を表示します。非表示にしても保存済みの文章は残ります。</p>
  {state&&<p className="text-sm text-zinc-300">現在：{state.enabled?"表示中":"非表示"} · {state.version?"最終保存 "+when(state.updated_at):"まだ保存されていません"}</p>}
  {error&&<p role="alert" className="rounded-lg border border-red-900 bg-red-950/30 p-3 text-sm">{error}</p>}
  {notice&&<p role="status" className="text-sm text-green-300">{notice}</p>}
  <form onSubmit={save} className="space-y-4">
   <label className="block space-y-2"><span>お知らせ本文（300文字まで）</span><textarea rows={5} value={draft} disabled={busy||!state} onChange={e=>{setDraft(e.target.value);setNotice("");setError("");}} aria-describedby="announcement-count announcement-error" className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-3 text-sm"/></label>
   <p id="announcement-count" className="text-end text-xs text-zinc-400">{checked.count??"—"}/{ANNOUNCEMENT_MAX_CHARACTERS}文字</p>
   <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" checked={enabled} disabled={busy||!state} onChange={e=>{setEnabled(e.target.checked);setNotice("");setError("");}}/>サイトに表示する</label>
   <p id="announcement-error" className="text-sm text-red-300">{checked.error}</p>
   <div className="rounded-lg border border-zinc-700 bg-black p-3"><p className="text-xs text-zinc-400">表示プレビュー{!enabled&&"（現在の入力は非表示）"}</p><AnnouncementBar message={enabled?draft:""}/></div>
   <div className="flex flex-wrap items-center gap-3"><button disabled={busy||!state} className={button+" bg-white font-bold text-black"}>{busy?"処理中…":"保存して反映"}</button>{dirty&&<span className="text-xs text-amber-300">保存していない変更があります</span>}</div>
  </form>
  <section className="space-y-3 border-t border-zinc-800 pt-5"><h3 className="font-bold">直近10件の変更履歴</h3>{state?.history.length===0&&<p className="text-sm text-zinc-400">変更履歴はまだありません。</p>}{state?.history.map(h=><div key={h.version} className="space-y-2 rounded-lg border border-zinc-800 p-3"><p className="text-xs text-zinc-400">{when(h.saved_at)} · {h.enabled?"表示":"非表示"}</p><p className="whitespace-pre-wrap break-words text-sm">{h.message||"（本文なし）"}</p><button type="button" disabled={busy} className={button} onClick={()=>{if(dirty&&!window.confirm("保存していない入力を置き換えますか？"))return;setDraft(h.message);setEnabled(h.enabled);setError("");setNotice("履歴を編集欄へ読み込みました。反映するには保存してください。");}}>この文章を編集欄へ</button></div>)}</section>
 </section>;
}
