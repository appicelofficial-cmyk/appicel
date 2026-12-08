"use client";
import { createContext,useContext,useEffect,useRef,useState,type ReactNode } from "react";
import { isLocale,LANGUAGES,localeDirection,translateUi,type Locale,type Values } from "./i18n";
import { requestPublicTranslation,type TranslationItem } from "./public-translation-client";
type LanguageContext = {locale:Locale;ready:boolean;t:(text:unknown,values?:Values)=>string;setLocale:(locale:Locale)=>void;available:boolean|null;original:boolean;setOriginal:(value:boolean)=>void;failed:boolean;reportFailure:()=>void;revision:number;retry:()=>void};
const Context=createContext<LanguageContext>({locale:"ja",ready:true,t:(s,v)=>translateUi("ja",s,v),setLocale:()=>{},available:null,original:false,setOriginal:()=>{},failed:false,reportFailure:()=>{},revision:0,retry:()=>{}});
export function useLanguage(){return useContext(Context);}
export function LanguageProvider({children}:{children:ReactNode}){
 const [locale,updateLocale]=useState<Locale>("ja"),[available,setAvailable]=useState<boolean|null>(null),[original,setOriginal]=useState(false),[failed,setFailed]=useState(false);
 const [ready,setReady]=useState(false),[revision,setRevision]=useState(0);
 const localeRef=useRef(locale);localeRef.current=locale;
 const translateRef=useRef((text:unknown,values?:Values)=>translateUi(localeRef.current,text,values));
 useEffect(()=>{try{const saved=localStorage.getItem("appicel_language");if(isLocale(saved)){localeRef.current=saved;updateLocale(saved);}}catch{}
  setReady(true);
  const controller=new AbortController();
  const timer=setTimeout(()=>{setAvailable(false);controller.abort();},5000);
  fetch("/api/translate-content",{signal:controller.signal}).then(r=>r.ok?r.json():Promise.reject()).then(r=>setAvailable(r.available===true)).catch(()=>{if(!controller.signal.aborted)setAvailable(false);}).finally(()=>clearTimeout(timer));
  return()=>{clearTimeout(timer);controller.abort();};
 },[]);
 useEffect(()=>{document.documentElement.lang=locale;document.documentElement.dir=localeDirection(locale);},[locale]);
 function setLocale(value:Locale){if(!isLocale(value))return;localeRef.current=value;updateLocale(value);setOriginal(false);setFailed(false);try{localStorage.setItem("appicel_language",value);}catch{}}
 return <Context.Provider value={{locale,ready,t:translateRef.current,setLocale,available,original,setOriginal,failed,reportFailure:()=>setFailed(true),revision,retry:()=>{setOriginal(false);setFailed(false);setRevision(r=>r+1);}}}>{children}</Context.Provider>;
}
export function LanguageSelector({compact=false}:{compact?:boolean}={}){
 const {locale,t,setLocale}=useLanguage();
 if(compact)return <label title={LANGUAGES.find(l=>l.code===locale)?.label} className="relative inline-flex h-11 w-[72px] items-center justify-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-white focus-within:ring-2 focus-within:ring-white">
  <span aria-hidden="true">🌐</span><span aria-hidden="true">{locale==="zh-Hans"?"简":locale==="zh-Hant"?"繁":locale.toUpperCase()}</span>
  <select aria-label={t("言語")} value={locale} onChange={e=>{if(isLocale(e.target.value))setLocale(e.target.value);}} style={{colorScheme:"dark",backgroundColor:"#18181b",color:"#f4f4f5"}} className="absolute -inset-px h-11 w-[72px] cursor-pointer opacity-0">
   {LANGUAGES.map(l=><option key={l.code} value={l.code} lang={l.code} style={{backgroundColor:"#18181b",color:"#f4f4f5"}}>{l.label}</option>)}
  </select></label>;
 return <label className="flex items-center gap-1 text-sm"><span aria-hidden="true">🌐</span><span className="sr-only">{t("言語")}</span>
  <select aria-label={t("言語")} value={locale} onChange={e=>{if(isLocale(e.target.value))setLocale(e.target.value);}} style={{colorScheme:"dark",backgroundColor:"#18181b",color:"#f4f4f5"}} className="max-w-[40vw] rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-2 text-white">
   {LANGUAGES.map(l=><option key={l.code} value={l.code} lang={l.code} style={{backgroundColor:"#18181b",color:"#f4f4f5"}}>{l.label}</option>)}
  </select></label>;
}
export function TranslationNotice(){
 const {locale,t,available,original,setOriginal,failed,retry}=useLanguage();
 if(available!==true)return locale!=="ja"&&available===false?<p role="status" className="px-3 pb-2 text-center text-xs text-gray-400">{t("投稿の自動翻訳は準備中です。原文を表示しています。")}</p>:null;
 return <div className="px-3 pb-2 text-center text-xs text-gray-400"><span>{t(failed?"翻訳できませんでした。原文を表示しています。":"自動翻訳")}</span>
  <button type="button" className="ml-3 min-h-8 underline" onClick={failed&&!original?retry:()=>setOriginal(!original)}>{t(failed&&!original?"翻訳を再試行":original?"翻訳を表示":"原文を表示")}</button></div>;
}
export function PublicText({children,item}:{children:string;item:TranslationItem}){
 const {locale,available,original,reportFailure,revision}=useLanguage();
 const ref=useRef<HTMLSpanElement>(null);
 const [visible,setVisible]=useState(false),[translated,setTranslated]=useState<{source:string;locale:Locale;text:string}|null>(null);
 useEffect(()=>{const element=ref.current;if(!element)return;
  if(typeof IntersectionObserver==="undefined"){setVisible(true);return;}
  const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:"100px"});observer.observe(element);return()=>observer.disconnect();
 },[]);
 useEffect(()=>{
  if(!visible||available!==true||original||!children.trim())return;
  let current=true;
  requestPublicTranslation(item,children,locale).then(text=>{if(current)setTranslated({source:children,locale,text});}).catch(()=>{if(current)reportFailure();});
  return()=>{current=false;};
  // Stable scalar identity prevents request restarts when the parent's clock ticks.
 },[visible,available,original,children,locale,item.id,item.kind,item.field,revision]);
 const text=!original&&translated?.locale===locale&&translated.source===children?translated.text:children;
 return <span ref={ref} translate="no" dir="auto" lang={text!==children?locale:undefined}>{text}</span>;
}
