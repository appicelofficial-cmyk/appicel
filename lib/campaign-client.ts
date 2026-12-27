"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {campaignState,type CampaignState} from "./release-campaign";
export function useReleaseCampaign(){
 const [campaign,setCampaign]=useState<CampaignState|null>(null),[campaignError,setCampaignError]=useState(false);
 const mounted=useRef(false),pending=useRef<AbortController|null>(null);
 const refreshCampaign=useCallback(async()=>{
  if(pending.current)return;const controller=new AbortController();pending.current=controller;const timer=setTimeout(()=>controller.abort(),10000);
  try{const response=await fetch("/api/site-campaign",{cache:"no-store",credentials:"omit",signal:controller.signal});if(!response.ok)throw Error();const state=campaignState(await response.json());if(mounted.current&&pending.current===controller){setCampaign(state);setCampaignError(false);}}
  catch{if(mounted.current&&pending.current===controller){setCampaign(null);setCampaignError(true);}}
  finally{clearTimeout(timer);if(pending.current===controller)pending.current=null;}
 },[]);
 useEffect(()=>{mounted.current=true;const refresh=()=>{if(document.visibilityState==="visible")void refreshCampaign();};void refreshCampaign();const timer=setInterval(refresh,30000);window.addEventListener("focus",refresh);document.addEventListener("visibilitychange",refresh);return()=>{mounted.current=false;clearInterval(timer);window.removeEventListener("focus",refresh);document.removeEventListener("visibilitychange",refresh);pending.current?.abort();pending.current=null;};},[refreshCampaign]);
 return{campaign,campaignError,refreshCampaign};
}
