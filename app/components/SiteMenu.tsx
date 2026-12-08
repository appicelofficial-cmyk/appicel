"use client";
import {useEffect,useRef,useState} from "react";
import {useLanguage} from "../../lib/language-client";
import {INFORMATION_LINKS} from "../../lib/site-information";

export default function SiteMenu(){
 const {t}=useLanguage(),[open,setOpen]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{const el=dialog.current;if(!el)return;if(open&&!el.open)el.showModal();if(!open&&el.open)el.close();},[open]);
 useEffect(()=>{if(!open)return;const previous=document.body.style.overflow;document.body.style.overflow="hidden";return()=>{document.body.style.overflow=previous;};},[open]);
 function close(){setOpen(false);trigger.current?.focus();}
 return <>
  <button ref={trigger} type="button" aria-label={t("メニュー")} aria-expanded={open} aria-controls="site-menu" onClick={()=>setOpen(true)} className="flex h-11 w-11 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 text-white focus-visible:ring-2 focus-visible:ring-white">
   <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
  </button>
  <dialog ref={dialog} id="site-menu" aria-labelledby="site-menu-title" onCancel={close} onClose={close} onClick={e=>{if(e.target===e.currentTarget)close();}} className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[min(320px,90vw)] max-w-none border-r border-zinc-700 bg-zinc-950 p-0 text-white backdrop:bg-black/70">
   <div dir="auto" className="flex h-full flex-col overflow-y-auto p-5" style={{paddingTop:"max(20px, env(safe-area-inset-top))",paddingBottom:"max(20px, env(safe-area-inset-bottom))"}}>
    <div className="mb-5 flex items-center justify-between gap-3"><h2 id="site-menu-title" className="text-lg font-bold">{t("メニュー")}</h2><button type="button" onClick={close} aria-label={t("閉じる")} className="flex h-11 w-11 items-center justify-center rounded-lg text-3xl hover:bg-zinc-800">×</button></div>
    <nav aria-label={t("サイト情報")} className="space-y-2">{INFORMATION_LINKS.map(l=><a key={l.href} href={l.href} className="flex min-h-12 items-center rounded-xl border border-zinc-800 px-4 py-3 text-start hover:bg-zinc-800">{t(l.title)}</a>)}</nav>
    <p className="mt-auto pt-8 text-sm text-zinc-500">Appicel</p>
   </div>
  </dialog>
 </>;
}
