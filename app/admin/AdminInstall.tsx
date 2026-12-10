"use client";
import {useEffect,useState} from "react";
type InstallEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:string}>};
export default function AdminInstall(){
 const [prompt,setPrompt]=useState<InstallEvent|null>(null),[installed,setInstalled]=useState(false),[message,setMessage]=useState("");
 useEffect(()=>{
  const media=window.matchMedia("(display-mode: standalone)"),update=()=>setInstalled(media.matches||Boolean((navigator as Navigator&{standalone?:boolean}).standalone));update();media.addEventListener("change",update);
  const available=(e:Event)=>{e.preventDefault();setPrompt(e as InstallEvent);},done=()=>{setInstalled(true);setPrompt(null);};window.addEventListener("beforeinstallprompt",available);window.addEventListener("appinstalled",done);
  if("serviceWorker" in navigator)navigator.serviceWorker.register("/admin/sw.js",{scope:"/admin",updateViaCache:"none"}).catch(()=>setMessage("自動インストールの準備ができませんでした。下のブラウザメニューからの追加方法をご利用ください。"));
  return()=>{media.removeEventListener("change",update);window.removeEventListener("beforeinstallprompt",available);window.removeEventListener("appinstalled",done);};
 },[]);
 async function install(){if(!prompt)return;try{await prompt.prompt();await prompt.userChoice;}catch{setMessage("ブラウザのメニューからアプリを追加してください。");}finally{setPrompt(null);}}
 return <section aria-label="管理アプリの追加" className="my-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-sm">
  {installed?<p className="text-zinc-300">Appicel管理アプリで起動しています。</p>:<><div className="flex flex-wrap items-center justify-between gap-3"><p>PC・スマホのアイコンから管理画面を開けます。</p>{prompt&&<button onClick={install} className="min-h-11 rounded-lg border border-sky-700 px-4 py-2 text-sky-200">管理アプリをインストール</button>}</div>
   <details className="mt-3 text-zinc-400"><summary className="cursor-pointer py-2">アイコンを追加する方法</summary><ul className="mt-2 list-disc space-y-2 ps-5 leading-6"><li>PCのChrome・Edge：アドレス欄付近のインストール、またはブラウザのメニューから「アプリとしてインストール」を選びます。</li><li>iPhone・iPadのSafari：共有メニューから「ホーム画面に追加」。表示される場合は「Webアプリとして開く」をオンにします。</li><li>Android：ブラウザのメニューから「アプリをインストール」または「ホーム画面に追加」を選びます。</li></ul></details></>}
  <p className="mt-3 text-xs leading-6 text-zinc-500">操作にはインターネット接続と管理者ログインが必要です。Appicelと同じサーバーを使うため、サイト停止時も独立して稼働するアプリではありません。</p>{message&&<p role="status" className="mt-2 text-amber-200">{message}</p>}
 </section>;
}
