"use client";
import {useEffect,useState} from "react";
export default function MonitorSetup(){
 const [settings,setSettings]=useState<any>(null),[keys,setKeys]=useState<Record<string,string>|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false),[show,setShow]=useState(false);
 useEffect(()=>{fetch("/api/support/monitor-setup",{cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);setSettings(d);}).catch(e=>setError(e.message));},[]);
 async function issue(){
  if(settings?.configured&&!confirm("現在の監視接続情報を再発行します。未送信の記録があれば先に送信を完了し、GitHubの接続情報も更新する必要があります。続けますか？"))return;
  setBusy(true);setError("");try{const r=await fetch("/api/support/monitor-setup",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({replace:Boolean(settings?.configured)})});const d=await r.json();if(!r.ok)throw Error(d.error);setKeys(d);setSettings({...settings,configured:true});}catch(e:any){setError(e.message);}finally{setBusy(false);}
 }
 async function copy(value:string){try{await navigator.clipboard.writeText(value);}catch{setError("コピーできませんでした。「値を表示」を押し、欄の内容を選択してコピーしてください。");}}
 return <main lang="ja" dir="ltr" className="min-h-screen bg-black px-5 py-8 text-white"><div className="mx-auto max-w-2xl space-y-6">
  <a href="/support" className="text-sm text-zinc-400 underline">問い合わせ照合へ戻る</a><h1 className="text-2xl font-bold">外部監視の初期設定</h1>
  <p className="text-sm leading-7 text-zinc-300">Appicelとは別の場所から5分間隔を目安に確認します。監視が遅れたり停止した時間は、正常として扱わず「記録なし」と表示します。</p>
  {error&&<p role="alert" className="rounded-lg border border-red-900 bg-red-950 p-4 text-sm">{error}</p>}
  {settings&&<>
   <p className={settings.environment==="production"?"text-sm":"rounded-lg bg-amber-950 p-3 text-sm text-amber-200"}>接続先：{settings.environment==="production"?"本番":settings.environment==="test"?"検証用（本番監視には使わないでください）":"未確認（接続先を確認してください）"}</p>
   <p className="text-sm">接続情報：{settings.configured?"発行済み":"未発行"} ／ 監視記録：{settings.last_observed_at?new Date(settings.last_observed_at).toLocaleString("ja-JP"):"まだありません"}</p>
   <button disabled={busy} onClick={issue} className="min-h-11 rounded-lg bg-white px-5 py-3 font-bold text-black disabled:opacity-50">{busy?"発行中…":settings.configured?"接続情報を再発行":"監視専用の接続情報を発行"}</button>
  </>}
  {keys&&<section className="space-y-4 rounded-xl border border-zinc-700 p-5"><h2 className="font-bold">GitHubに登録する3項目</h2><p className="text-sm leading-7 text-amber-200">このページを閉じると監視トークンの再表示はできません。GitHubのSecretsに登録してください。DB全体を操作できるservice_roleキーは使用しません。</p>
   <label className="flex gap-2 text-sm"><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)}/>値を表示</label>
   {Object.entries(keys).map(([name,value])=><label key={name} className="block space-y-2"><span className="break-all text-xs text-zinc-400">{name}</span><div className="flex gap-2"><input readOnly type={show?"text":"password"} value={value} className="min-h-11 min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 p-2"/><button type="button" onClick={()=>copy(value)} className="min-h-11 rounded-lg border border-zinc-600 px-3">コピー</button></div></label>)}
  </section>}
  <ol className="list-decimal space-y-3 ps-5 text-sm leading-7 text-zinc-300"><li>GitHubのAppicelリポジトリで Settings → Secrets and variables → Actions を開き、上の3項目をSecretsに登録します。</li><li>同じ画面のVariablesに、APPICEL_DISPLAY_MONITOR_ENABLED を 1 として登録します。</li><li>本番に監視用コードを配信後、Actionsの「Display monitor」を手動実行し、監視記録が届くことを確認します。</li></ol>
  <p className="text-xs leading-6 text-zinc-400">GitHub Actionsの予定実行には遅延・停止があり得ます。公開リポジトリでは長期間更新がないと予定実行が無効になるため、照合画面の最終観測日時も確認してください。</p>
 </div></main>;
}
