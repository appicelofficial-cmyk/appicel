"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {admissionView,type AdmissionView} from "../../lib/site-admission";
const button="min-h-11 rounded-lg border border-zinc-600 px-4 py-2 text-sm disabled:opacity-40";
const when=(value:string)=>new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
export default function AdminAdmission({active,onExpired}:{active:boolean;onExpired:()=>void}){
 const [state,setState]=useState<AdmissionView|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const locked=useRef(false),alive=useRef(true),expired=useRef(onExpired),requests=useRef(new Set<AbortController>());
 useEffect(()=>{expired.current=onExpired;},[onExpired]);
 useEffect(()=>{alive.current=true;const controllers=requests.current;return()=>{alive.current=false;for(const c of controllers)c.abort();};},[]);
 const api=useCallback(async(body?:unknown)=>{
  const controller=new AbortController();requests.current.add(controller);const timer=setTimeout(()=>controller.abort(),12000);
  try{
   const response=await fetch("/api/support/admission",{method:body===undefined?"GET":"POST",cache:"no-store",signal:controller.signal,...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
   if(response.status===401){if(alive.current)expired.current();throw Error("管理者ログインが必要です。");}
   let data;try{data=await response.json();}catch{throw Error("応答を確認できません。最新の受付状態を読み直してください。");}
   if(!response.ok)throw Error(typeof data?.error==="string"?data.error:"受付状態を確認できません。");
   return admissionView(data);
  }finally{clearTimeout(timer);requests.current.delete(controller);}
 },[]);
 const load=useCallback(async()=>{if(locked.current)return;locked.current=true;setBusy(true);setError("");setNotice("");try{const result=await api();if(alive.current)setState(result);}catch(e){if(alive.current){setState(null);setError(e instanceof Error?e.message:"取得できませんでした。");}}finally{locked.current=false;if(alive.current)setBusy(false);}},[api]);
 useEffect(()=>{if(!active)return;const initial=setTimeout(()=>void load(),0),refresh=()=>void load();window.addEventListener("focus",refresh);return()=>{clearTimeout(initial);window.removeEventListener("focus",refresh);};},[active,load]);
 async function toggle(){
  if(locked.current||!state||state.environmentMode!=="normal")return;
  locked.current=true;setBusy(true);setError("");setNotice("");
  try{const result=await api({version:state.version,paused:!state.paused});if(alive.current){setState(result);setNotice(result.effectivePaused?"新規受付を停止しました。既存の掲載と決済済み注文の処理は継続します。":"新規受付を再開しました。");}}
  catch(e){if(alive.current){setState(null);setError(e instanceof Error?e.message:"保存結果を確認できません。最新の受付状態を読み直してください。");}}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 }
 return <section hidden={!active} data-testid="admin-admission" className="space-y-5 rounded-xl border border-zinc-800 p-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">新規受付の停止・再開</h2><button type="button" disabled={busy} onClick={()=>void load()} className={button}>最新の受付状態を読み直す</button></div>
  <p className="text-sm leading-7 text-zinc-400">再配信なしで、新しく始まる投稿・決済・アップロード・コメント投稿を停止／再開します。画像・動画・既存コメントの閲覧、既存注文の処理は続きます。切り替え前に開始した処理は完了する場合があります。</p>
  <p role="status" className="rounded-lg border border-zinc-700 p-4 font-semibold">現在：{state?(state.effectivePaused?"新規受付停止中":"新規受付中"):busy?"確認中…":"状態未確認"}</p>
  {state&&<p className="text-xs text-zinc-400">最終更新：{when(state.updated_at)}</p>}
  {state&&state.environmentMode!=="normal"&&<p className="text-sm leading-7 text-amber-300">サーバー設定による停止が優先されています。この画面からは解除できません。</p>}
  {error&&<p role="alert" className="rounded-lg border border-red-900 bg-red-950/30 p-3 text-sm">{error}</p>}
  {notice&&<p role="status" className="text-sm text-green-300">{notice}</p>}
  <button type="button" disabled={busy||!state||state.environmentMode!=="normal"} onClick={()=>void toggle()} className={button+" "+(state?.paused?"border-green-700 text-green-200":"border-amber-700 text-amber-200")}>{busy?"処理中…":state?.paused?"新規受付を再開":"新規受付を停止"}</button>
  <p className="text-sm leading-7 text-zinc-400">事前告知は「お知らせ」から行ってください。この操作は掲載期限の一時停止・延長や、返金を行うものではありません。</p>
  {state&&state.history.length>0&&<div><h3 className="mb-3 font-semibold">変更履歴（直近10件）</h3><ol className="space-y-2 text-sm text-zinc-300">{state.history.map(h=><li key={h.version} className="rounded-lg border border-zinc-800 p-3">{when(h.changed_at)} ／ {h.paused?"新規受付を停止":"新規受付を再開"}</li>)}</ol></div>}
 </section>;
}
