"use client";
import {formatMoney} from '../../lib/money';
import {useEffect,useState} from "react";
import SupportProcedure from "./SupportProcedure";
import SupportDesk,{type RequestSeed} from "./SupportDesk";
import AdminCells from "../admin/AdminCells";
import AdminInstall from "../admin/AdminInstall";
import AdminAnnouncement from "../admin/AdminAnnouncement";
import AdminAdmission from "../admin/AdminAdmission";
import AdminCampaign from "../admin/AdminCampaign";

const reasons:Record<string,string>={site_http:"サイトへの接続異常",site_dom:"盤面の表示処理の異常",board_api:"空き状況の取得異常",cell_missing:"対象投稿が盤面にありません",image_http:"画像への接続異常",image_type:"画像応答の形式異常",video_api:"動画URLの取得異常",video_http:"動画への接続異常",video_thumbnail:"動画サムネイルの取得異常",timeout:"接続タイムアウト",observer_error:"監視側の確認失敗",probe_budget:"今回の確認範囲外",manifest_unavailable:"監視対象の取得失敗",healthy:"確認時点では正常",no_evidence:"監視記録なし"};
const states:Record<string,string>={pending:"決済・掲載確定待ち",free:"無料掲載確定",paid:"掲載確定",cancelled:"取消し",refund_required:"自動返金が必要",refund_failed:"自動返金の再確認が必要",cell_taken_refunded:"自動返金の受付記録あり",succeeded:"成功",failed:"失敗",canceled:"取消し",requires_action:"追加対応が必要",unpaid:"未払い",no_payment_required:"支払い不要"};
const paymentStates:Record<string,string>={paid:"支払い済み",unpaid:"未払い",no_payment_required:"支払い不要"};
const refundStates:Record<string,string>={succeeded:"Stripeで返金成功",pending:"返金保留",requires_action:"追加対応が必要",failed:"返金失敗",canceled:"返金取消し"};
const eventLabels:Record<string,string>={order_state:"注文状態の記録",backfill:"導入時の既存注文の記録",cell_removed:"投稿データの削除（理由は別途確認）",cell_restored:"投稿データの復元",cell_changed:"投稿データの変更",order_removed:"元の注文データの削除"};
const when=(v:unknown)=>typeof v==="string"&&Number.isFinite(Date.parse(v))?new Intl.DateTimeFormat("ja-JP",{timeZone:"Asia/Tokyo",dateStyle:"medium",timeStyle:"medium"}).format(new Date(v)):"記録なし";
const duration=(ms:number)=>`${Math.floor(ms/3600000)}時間${Math.floor(ms%3600000/60000)}分${Math.floor(ms%60000/1000)}秒`;
const money=formatMoney;
async function api(path:string,body?:unknown,method="POST"){
 const r=await fetch("/api/support/"+path,{method,cache:"no-store",...(body!==undefined?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw Object.assign(Error(data.error||"照合情報を取得できませんでした。"),{mfaRequired:Boolean(data.mfaRequired)});return data;
}
function Field({label,children}:{label:string;children:React.ReactNode}){return <div className="min-w-0 rounded-xl border border-zinc-800 bg-zinc-950 p-4"><dt className="mb-2 text-xs text-zinc-400">{label}</dt><dd className="break-words text-sm">{children}</dd></div>;}
export default function SupportConsole(){
 const [authenticated,setAuthenticated]=useState<boolean|null>(null),[password,setPassword]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [mfaRequired,setMfaRequired]=useState(false),[loginCode,setLoginCode]=useState(""),[recoveryCode,setRecoveryCode]=useState(""),[useRecovery,setUseRecovery]=useState(false);
 const [currency,setCurrency]=useState('usd');
 const [mode,setMode]=useState("email"),[email,setEmail]=useState(""),[date,setDate]=useState(()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10)),[amount,setAmount]=useState(""),[identifier,setIdentifier]=useState("");
 const [results,setResults]=useState<any[]|null>(null),[truncated,setTruncated]=useState(false),[selected,setSelected]=useState<any>(null);
 const [workspace,setWorkspace]=useState<"lookup"|"incidents"|"requests"|"cells"|"announcement"|"admission"|"campaign">("lookup"),[requestSeed,setRequestSeed]=useState<RequestSeed|null>(null),[deskDirty,setDeskDirty]=useState(false);
 useEffect(()=>{let live=true;api("session",undefined,"GET").then(r=>{if(live){setAuthenticated(r.authenticated);setMfaRequired(Boolean(r.mfaRequired));if(!r.configured)setError("管理者用パスワードの設定が必要です。");}}).catch(e=>{if(live){setAuthenticated(false);setError(e.message);}});return()=>{live=false;};},[]);
 useEffect(()=>{if(!authenticated)return;let live=true;const check=()=>{api("session",undefined,"GET").then(r=>{if(live&&!r.authenticated){setAuthenticated(false);setSelected(null);setResults(null);setRequestSeed(null);setWorkspace("lookup");setDeskDirty(false);}}).catch(()=>{});};const timer=setInterval(check,60000);window.addEventListener("focus",check);return()=>{live=false;clearInterval(timer);window.removeEventListener("focus",check);};},[authenticated]);
 async function login(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");try{const r=await api("session",{password,...(mfaRequired?(useRecovery?{recovery:recoveryCode}:{code:loginCode}):{})});setAuthenticated(true);setMfaRequired(Boolean(r.mfaRequired));}catch(e:any){if(e.mfaRequired)setMfaRequired(true);setError(e.message);}finally{setPassword("");setLoginCode("");setRecoveryCode("");setBusy(false);}}
 async function logout(){try{await api("session",undefined,"DELETE");setAuthenticated(false);setSelected(null);setResults(null);setEmail("");setIdentifier("");setPassword("");setLoginCode("");setRecoveryCode("");setRequestSeed(null);setWorkspace("lookup");setDeskDirty(false);setError("");}catch(e){setError(e instanceof Error?e.message:"ログアウトを完了できませんでした。");}}
 async function search(e:React.FormEvent){e.preventDefault();setBusy(true);setError("");setSelected(null);setResults(null);try{const r=await api("search",mode==="email"?{email,date,amount,currency}:{identifier});setResults(r.matches);setTruncated(r.truncated);}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 async function openCase(id:string){setBusy(true);setError("");setSelected(null);try{setSelected(await api("case",{sessionId:id}));}catch(e:any){setError(e.message);}finally{setBusy(false);}}
 const input="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 p-3 text-white",button="min-h-11 rounded-lg border border-zinc-600 px-4 py-2 disabled:opacity-50";
 const h=selected?.order?.history,display=selected?.display,total=display?.available?display.end-display.start:0;
 return <main lang="ja" dir="ltr" className="min-h-screen bg-black px-4 pb-12 text-white">
  <div className="mx-auto max-w-5xl">
   <header className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 py-5"><a href="/admin" className="text-2xl font-bold">Appicel管理</a><h1 className="text-lg font-semibold">運営専用</h1>{authenticated&&<button onClick={logout} className={button}>ログアウト</button>}</header>
   <p className="my-5 text-sm leading-7 text-zinc-400">決済・掲載照合、障害、問い合わせ、セル、お知らせ、受付状態を管理します。返金はStripeで行います。セル削除には専用パスワードと対象の確認が必要です。日時は日本時間で表示します。{authenticated&&<a href="/admin/setup" className="ms-3 underline">監視の初期設定</a>}{authenticated&&<a href="/admin/security" className="ms-3 underline">二段階認証</a>}</p>
   <AdminInstall/>
   {authenticated&&<SupportProcedure/>}
   {error&&<p role="alert" className="my-4 rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm">{error}</p>}
   {authenticated===null?<p>ログイン状態を確認中…</p>:!authenticated?<form onSubmit={login} className="max-w-md space-y-4 rounded-xl border border-zinc-800 p-5"><label className="block space-y-2"><span>管理者パスワード</span><input aria-label="管理者パスワード" autoComplete="current-password" type="password" required value={password} onChange={e=>setPassword(e.target.value)} className={input}/></label><p className="text-xs leading-6 text-zinc-400">照合専用パスワードが未設定の場合は、既存の管理者削除用パスワードを使用します。</p>{mfaRequired&&<><label className="flex gap-3 text-sm"><input type="checkbox" checked={useRecovery} onChange={e=>{setUseRecovery(e.target.checked);setLoginCode("");setRecoveryCode("");}}/>復旧コードを使う</label><label className="block space-y-2"><span>{useRecovery?"未使用の復旧コード":"認証アプリの6桁コード"}</span><input required className={input} autoComplete={useRecovery?"off":"one-time-code"} inputMode={useRecovery?"text":"numeric"} maxLength={useRecovery?40:6} value={useRecovery?recoveryCode:loginCode} onChange={e=>useRecovery?setRecoveryCode(e.target.value):setLoginCode(e.target.value.replace(/\D/g,""))}/></label><p className="text-xs text-zinc-400">同じ6桁コードは一度だけ使えます。再ログイン時は次のコードをお待ちください。</p></>}<button disabled={busy} className={button}>{busy?"確認中…":"ログイン"}</button></form>:<>
    <nav aria-label="管理メニュー" className="my-5 flex flex-wrap gap-2">{([["lookup","決済・掲載照合"],["incidents","障害・対象注文"],["requests","問い合わせ管理"],["cells","セル管理・削除"],["announcement","お知らせ"],["admission","受付停止・再開"],["campaign","無料キャンペーン"]] as const).map(([v,l])=><button key={v} aria-pressed={workspace===v} className={`${button} ${workspace===v?"bg-white text-black":""}`} onClick={()=>setWorkspace(v)}>{l}</button>)}</nav>
    <SupportDesk panel={workspace==="incidents"||workspace==="requests"?workspace:null} seed={requestSeed} onDirty={setDeskDirty} onExpired={()=>{setAuthenticated(false);setSelected(null);setResults(null);setRequestSeed(null);setWorkspace("lookup");setDeskDirty(false);}} onInspect={id=>{setWorkspace("lookup");void openCase(id);}}/>
    <div hidden={workspace!=="cells"}><AdminCells active={workspace==="cells"} onSessionExpired={()=>{setAuthenticated(false);setSelected(null);setResults(null);setRequestSeed(null);setWorkspace("lookup");setDeskDirty(false);}}/></div>
    <AdminAnnouncement active={workspace==="announcement"} onExpired={()=>{setAuthenticated(false);setSelected(null);setResults(null);setRequestSeed(null);setWorkspace("lookup");setDeskDirty(false);}}/>
    <AdminAdmission active={workspace==="admission"} onExpired={()=>{setAuthenticated(false);setSelected(null);setResults(null);setRequestSeed(null);setWorkspace("lookup");setDeskDirty(false);}}/>
    <AdminCampaign active={workspace==="campaign"} onExpired={()=>{setAuthenticated(false);setSelected(null);setResults(null);setRequestSeed(null);setWorkspace("lookup");setDeskDirty(false);}}/>
    <div hidden={workspace!=="lookup"}>
    <form onSubmit={search} className="space-y-4 rounded-xl border border-zinc-800 p-5">
     <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setMode("email")} aria-pressed={mode==="email"} className={`${button} ${mode==="email"?"bg-white text-black":""}`}>メールアドレスで探す</button><button type="button" onClick={()=>setMode("id")} aria-pressed={mode==="id"} className={`${button} ${mode==="id"?"bg-white text-black":""}`}>決済ID・注文番号で探す</button></div>
     {mode==="email"?<div className="grid gap-4 md:grid-cols-3"><label className="space-y-2"><span className="block text-sm">決済時のメールアドレス</span><input type="email" required value={email} onChange={e=>setEmail(e.target.value)} className={input}/></label><label className="space-y-2"><span className="block text-sm">決済した日（前後1日も検索）</span><input type="date" required value={date} onChange={e=>setDate(e.target.value)} className={input}/></label><label className="space-y-2"><span className="block text-sm">支払金額（任意）</span><select aria-label="決済通貨" value={currency} onChange={e=>{setCurrency(e.target.value);setAmount("");}} className={input}><option value="usd">USD 米ドル</option><option value="jpy">JPY 日本円（旧注文）</option></select><input type="number" min="0" step={currency==="usd"?"0.01":"1"} value={amount} onChange={e=>setAmount(e.target.value)} className={input}/></label></div>:<label className="block space-y-2"><span>Stripeの決済ID・セッションID、またはAppicel注文番号</span><input required value={identifier} onChange={e=>setIdentifier(e.target.value.trim())} className={input} placeholder="pi_… / cs_… / 注文番号"/></label>}
     <button disabled={busy} className={`${button} bg-white font-semibold text-black`}>{busy?"照合中…":"照合する"}</button>
    </form>
    {truncated&&<p role="status" className="mt-4 text-amber-300">検索上限に達しました。金額を指定するか、決済IDで照合してください。</p>}
    {results&&<section className="my-6"><h2 className="mb-3 font-semibold">検索結果 {results.length}件</h2>{!results.length?<p className="text-sm text-zinc-400">該当する決済が見つかりません。別の決済日や決済IDもご確認ください。</p>:<div className="space-y-3">{results.map((r,i)=><div key={r.payment?.sessionId||i} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-zinc-800 p-4"><div><p className="font-semibold">{r.order?.history?.title||"投稿内容の記録なし"} ／ {money(r.payment?.amount??r.order?.history?.amount_minor??r.order?.history?.amount_yen??null,r.payment?.currency||r.order?.history?.currency||"jpy")}</p><p className="mt-2 text-xs text-zinc-400">決済セッション作成：{when(r.payment?.createdAt)} ／ {paymentStates[r.payment?.paymentStatus]||r.payment?.paymentStatus||"Stripe未照合"}</p></div>{r.payment&&<button disabled={busy} onClick={()=>openCase(r.payment.sessionId)} className={button}>詳しく確認</button>}</div>)}</div>}</section>}
    {selected&&<section className="mt-8 space-y-6" aria-label="照合結果">
     <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">照合結果</h2><div className="flex gap-2"><a href={selected.dashboardUrl} target="_blank" rel="noopener noreferrer" className={button}>Stripeで決済を開く</a><button className={button} onClick={()=>window.print()}>印刷・PDF保存</button></div></div>
     {!selected.payment.livemode&&<p className="rounded-lg bg-blue-950 p-3 text-sm">Stripeテスト決済です。実際の入出金ではありません。</p>}
     <button className={button} onClick={()=>{if(deskDirty&&!confirm("保存していない案件の入力を破棄して、この注文の問い合わせを作成しますか？"))return;setRequestSeed({order_id:selected.payment.orderId,contact_email:selected.payment.email||"",nonce:crypto.randomUUID()});setWorkspace("requests");}}>この注文の問い合わせを登録</button>
     <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <Field label="決済時のメール">{selected.payment.email||"記録なし"}</Field><Field label="元の決済金額／Stripeの支払状態">{money(selected.payment.amount,selected.payment.currency)} ／ {paymentStates[selected.payment.paymentStatus]||selected.payment.paymentStatus}</Field>
      <Field label="Appicelの注文状態">{states[selected.order.current?.status||h?.status]||selected.order.current?.status||h?.status||"記録なし"}</Field>
      <Field label="投稿・座標">{h?.title||"記録なし"} {h?.x!==null&&h?.x!==undefined?`(${h.x}, ${h.y})`:""}</Field><Field label="掲載期間の記録">{when(h?.publication_start)} ～ {when(h?.publication_end)}</Field>
      <Field label="現在の投稿データ">{selected.order.cell?Date.parse(selected.order.cell.expires_at)>Date.now()?"掲載期間内の投稿データあり":"掲載期限終了":"現在の投稿データなし"}</Field>
      <Field label="Stripeで返金成功の記録">{money(selected.refunded,selected.payment.currency)}</Field><Field label="Stripeで返金保留・要対応">{money(selected.pendingRefund,selected.payment.currency)}</Field><Field label="監視の最終観測">{when(selected.monitor?.last_observed_at)}</Field>
     </dl>
     {(!selected.monitor?.last_observed_at||Date.now()-Date.parse(selected.monitor.last_observed_at)>10*60000)&&<p role="status" className="rounded-lg border border-amber-900 bg-amber-950/40 p-4 text-sm text-amber-200">監視記録がまだないか、最終観測から10分以上経過しています。監視の初期設定とGitHubの実行状態を確認してください。この状態だけでサイトの障害とは断定できません。</p>}
     <details className="rounded-lg border border-zinc-800 p-4"><summary>注文・決済・投稿の識別番号</summary><dl className="mt-4 space-y-2 break-all text-xs text-zinc-400"><dt>注文</dt><dd>{selected.payment.orderId}</dd><dt>セッション</dt><dd>{selected.payment.sessionId}</dd><dt>決済</dt><dd>{selected.payment.paymentIntent||"未確定"}</dd><dt>投稿</dt><dd>{h?.cell_id||"記録なし"}</dd></dl></details>
     {h?.source==="backfill"&&<p className="text-sm text-amber-300">監視導入前の注文から照合した記録です。過去の表示状況は、残っている観測記録の範囲で確認してください。</p>}
     <section className="rounded-xl border border-zinc-800 p-5"><h3 className="text-lg font-semibold">表示状況の記録</h3><p className="mt-2 text-sm leading-7 text-zinc-400">盤面の表示処理と画像・動画の通信経路を外部から確認します。全端末の見え方や動画全編の再生を証明する記録ではありません。</p>
      {!display.available?<p className="mt-4 text-amber-300">{display.reason}</p>:<>
       <dl className="my-5 grid gap-3 sm:grid-cols-3"><Field label="観測から推定した未表示">{duration(display.estimatedFailedMs)}</Field><Field label="記録がなく判断できない時間">{duration(display.unknownMs)}</Field><Field label="障害時間のみで計算した返金参考額">{money(selected.estimatedRefund,selected.payment.currency)}<small className="mt-2 block text-xs text-zinc-400">既返金・保留分の控除前。自動返金されません。</small></Field></dl>
       <div className="flex h-3 overflow-hidden rounded-full bg-zinc-700" aria-label="観測対象時間の内訳"><span className="bg-emerald-600" style={{width:100*Math.max(0,total-display.estimatedFailedMs-display.unknownMs)/total+"%"}}/><span className="bg-red-600" style={{width:100*display.estimatedFailedMs/total+"%"}}/><span className="bg-zinc-500" style={{width:100*display.unknownMs/total+"%"}}/></div><p className="mt-2 text-xs text-zinc-400">緑：正常と推定 ／ 赤：未表示と推定 ／ 灰：記録なし</p>
       <p className="mt-4 text-sm leading-7 text-amber-200">{display.note}</p>
       {display.failed.length>0?<div className="mt-5 overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th className="p-2">推定区間</th><th className="p-2">時間</th><th className="p-2">確認された症状</th></tr></thead><tbody>{display.failed.map((r:any,i:number)=><tr key={i} className="border-t border-zinc-800"><td className="p-2">{when(new Date(r.start).toISOString())}<br/>～{when(new Date(r.end).toISOString())}</td><td className="p-2 whitespace-nowrap">{duration(r.end-r.start)}</td><td className="p-2">{r.reasons.map((s:string)=>reasons[s]||s).join("・")}</td></tr>)}</tbody></table></div>:<p className="mt-4 text-sm">推計に使える異常区間の記録はありません。未表示時間がなかったことを意味するものではありません。</p>}
      </>}
     </section>
     <section><h3 className="mb-3 font-semibold">投稿・注文の履歴</h3><div className="space-y-2">{selected.events.map((e:any)=><p key={e.id} className="rounded-lg border border-zinc-800 p-3 text-sm">{when(e.occurred_at)} ／ {eventLabels[e.kind]||e.kind}{e.detail?.status?" ／ "+(states[e.detail.status]||e.detail.status):""}</p>)}</div></section>
     <section><h3 className="mb-3 font-semibold">Stripeの返金履歴</h3><p className="mb-3 text-xs text-zinc-400">Stripe側の処理状態です。顧客の口座・明細への反映を確認した記録ではありません。</p>{selected.refundsTruncated&&<p className="text-amber-300">返金履歴の取得上限に達しました。Stripeで全履歴を確認してください。</p>}{selected.refunds.length?selected.refunds.map((r:any)=><p key={r.id} className="my-2 rounded-lg border border-zinc-800 p-3 text-sm">{when(r.createdAt)} ／ {money(r.amount,r.currency)} ／ {refundStates[r.status]||r.status}<span className="mt-1 block break-all text-xs text-zinc-500">{r.id}</span></p>):<p className="text-sm text-zinc-400">返金の記録なし</p>}</section>
    </section>}
    </div>
   </>}
  </div>
 </main>;
}
