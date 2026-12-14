"use client";
import {useEffect,useState} from "react";
import {useLanguage} from "../../lib/language-client";
import {countPostCharacters} from "../../lib/post-text";
export default function AnnouncementBar({message}:{message?:string}){
 const {t}=useLanguage();const [published,setPublished]=useState("");
 useEffect(()=>{
  if(message!==undefined)return;
  let live=true,pending:AbortController|null=null;
  async function refresh(){
   if(document.visibilityState==="hidden"||pending)return;
   const controller=new AbortController();pending=controller;const timeout=setTimeout(()=>controller.abort(),10000);
   try{const response=await fetch("/api/site-announcement",{cache:"no-store",credentials:"omit",signal:controller.signal});if(!response.ok)throw Error();const data=await response.json();if(typeof data.message!=="string")throw Error();if(live)setPublished(data.message);}
   catch{/* Retain the last known notice during a temporary network failure. */}
   finally{clearTimeout(timeout);if(pending===controller)pending=null;}
  }
  void refresh();const timer=setInterval(()=>void refresh(),60000);const focus=()=>void refresh();window.addEventListener("focus",focus);document.addEventListener("visibilitychange",focus);
  return()=>{live=false;clearInterval(timer);pending?.abort();window.removeEventListener("focus",focus);document.removeEventListener("visibilitychange",focus);};
 },[message]);
 const text=(message??published).trim();
 return <div data-testid="site-announcement" data-active={Boolean(text)} className="site-announcement shrink-0 px-3 text-sm text-amber-200" role={text?"region":undefined} aria-label={text?t("お知らせ"):undefined} aria-hidden={!text||undefined}>
  {text&&<div className="site-announcement-window" dir="ltr" tabIndex={0}>
   <span className="sr-only">{text}</span>
   <div aria-hidden="true" key={text} className="site-announcement-track" style={{animationDuration:Math.max(18,(countPostCharacters(text)??text.length)*0.35)+"s"}}><span dir="auto">{text}</span></div>
  </div>}
 </div>;
}
