"use client";
import {useEffect,useState} from "react";
import {useLanguage} from "../../lib/language-client";

export default function MaintenanceNotice(){
 const {t}=useLanguage(),[paused,setPaused]=useState<boolean|null>(null);
 useEffect(()=>{
  let live=true,pending:AbortController|null=null;
  async function refresh(){
   if(document.visibilityState==="hidden"||pending)return;
   const controller=new AbortController();pending=controller;const timeout=setTimeout(()=>controller.abort(),10000);
   try{
    const response=await fetch("/api/site-admission",{cache:"no-store",credentials:"omit",signal:controller.signal});
    if(!response.ok)throw Error();const data=await response.json();
    if(typeof data.paused!=="boolean")throw Error();if(live)setPaused(data.paused);
   }catch{/* Retain the last confirmed status during a temporary network failure. */}
   finally{clearTimeout(timeout);if(pending===controller)pending=null;}
  }
  void refresh();const timer=setInterval(()=>void refresh(),30000),focus=()=>void refresh();
  window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);
  return()=>{live=false;clearInterval(timer);pending?.abort();window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);};
 },[]);
 if(paused!==true)return null;
 return <div data-testid="maintenance-notice" role="status" aria-atomic="true" className="mx-3 my-2 shrink-0 rounded-lg border border-amber-700 bg-amber-950/40 px-3 py-3 text-center text-sm leading-6 text-amber-100">
  {t("メンテナンス中のため新規投稿の受付を停止しています")}
 </div>;
}
