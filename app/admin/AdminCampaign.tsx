"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {campaignAdminState,type CampaignAdminState} from "../../lib/release-campaign";
const button="min-h-11 rounded-lg border border-zinc-600 px-4 py-2 text-sm disabled:opacity-40";
const when=(value:string)=>new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
export default function AdminCampaign({active,onExpired}:{active:boolean;onExpired:()=>void}){
 const [state,setState]=useState<CampaignAdminState|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
 const locked=useRef(false),alive=useRef(true),expired=useRef(onExpired),requests=useRef(new Set<AbortController>());
 useEffect(()=>{expired.current=onExpired;},[onExpired]);useEffect(()=>{alive.current=true;const controllers=requests.current;return()=>{alive.current=false;for(const c of controllers)c.abort();};},[]);
 const api=useCallback(async(body?:unknown)=>{const controller=new AbortController();requests.current.add(controller);const timer=setTimeout(()=>controller.abort(),12000);try{
  const r=await fetch("/api/support/campaign",{method:body===undefined?"GET":"POST",cache:"no-store",signal:controller.signal,...(body===undefined?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})});
  if(r.status===401){if(alive.current)expired.current();throw Error("管理者ログインが必要です。");}let data;try{data=await r.json();}catch{throw Error("最新のキャンペーン状態を読み直してください。");}if(!r.ok)throw Error(data.error||"保存結果を確認できません。");return campaignAdminState(data);
 }finally{clearTimeout(timer);requests.current.delete(controller);}},[]);
 const load=useCallback(async()=>{if(locked.current)return;locked.current=true;setBusy(true);setError("");setNotice("");try{const r=await api();if(alive.current)setState(r);}catch(e){if(alive.current){setState(null);setError(e instanceof Error?e.message:"取得できませんでした。");}}finally{locked.current=false;if(alive.current)setBusy(false);}},[api]);
 useEffect(()=>{if(!active)return;const initial=setTimeout(()=>void load(),0),refresh=()=>void load();window.addEventListener("focus",refresh);return()=>{clearTimeout(initial);window.removeEventListener("focus",refresh);};},[active,load]);
 async function toggle(){if(locked.current||!state)return;if(!confirm(state.enabled?"キャンペーンを終了し、通常1日プランを$1に戻しますか？既に受け付けた無料掲載は期限まで続きます。":"通常1日プランをリリース記念で無料にしますか？"))return;locked.current=true;setBusy(true);setError("");setNotice("");try{const r=await api({version:state.version,enabled:!state.enabled});if(alive.current){setState(r);setNotice(r.enabled?"無料キャンペーンを開始しました。":"キャンペーンを終了しました。通常1日プランは$1です。");}}catch(e){if(alive.current){setState(null);setError(e instanceof Error?e.message:"最新の状態を読み直してください。");}}finally{locked.current=false;if(alive.current)setBusy(false);}}
 return <section hidden={!active} data-testid="admin-campaign" className="space-y-5 rounded-xl border border-zinc-800 p-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">リリース記念キャンペーン</h2><button type="button" disabled={busy} onClick={()=>void load()} className={button}>最新のキャンペーン状態を読み直す</button></div>
  <p className="text-sm leading-7 text-zinc-400">通常セルの1日（24時間）プランだけを、通常価格$1から無料にします。終了日はありません。7日プランとプレミアムの料金は変わりません。無料掲載はStripeを使わず、同じブラウザ・接続元それぞれ24時間に3件までです。</p>
  <p role="status" className="rounded-lg border border-zinc-700 p-4 font-semibold">現在：{state?(state.enabled?"キャンペーン実施中：通常1日 $1 → 無料":"キャンペーン終了：通常1日 $1"):busy?"確認中…":"状態未確認"}</p>
  {state&&<p className="text-xs text-zinc-400">最終更新：{when(state.updated_at)}</p>}{error&&<p role="alert" className="text-sm text-red-300">{error}</p>}{notice&&<p role="status" className="text-sm text-green-300">{notice}</p>}
  <button type="button" disabled={busy||!state} onClick={()=>void toggle()} className={button}>{busy?"処理中…":state?.enabled?"無料キャンペーンを終了":"無料キャンペーンを開始"}</button>
  <p className="text-sm leading-7 text-zinc-400">受付停止が優先されます。終了しても受付済みの無料掲載は24時間継続し、後から請求しません。既存の有料注文は申込時の金額のままです。利用者の画面は最大約30秒で更新され、古い無料表示のまま有料決済を開始することはありません。</p>
  {state&&state.history.length>0&&<div><h3 className="mb-3 font-semibold">変更履歴（直近10件）</h3><ol className="space-y-2 text-sm text-zinc-300">{state.history.map(h=><li key={h.version} className="rounded-lg border border-zinc-800 p-3">{when(h.changed_at)} ／ {h.enabled?"無料キャンペーンを開始":"無料キャンペーンを終了"}</li>)}</ol></div>}
 </section>;
}
