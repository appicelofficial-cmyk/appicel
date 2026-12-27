import {salePlan} from "./plans";
export type CampaignState={enabled:boolean;version:number};
export type CampaignAdminState=CampaignState&{updated_at:string;history:{enabled:boolean;version:number;changed_at:string}[]};
export const CAMPAIGN_PRICE_CHANGED="料金が変更されています。表示された料金を確認して、もう一度お申し込みください。";
export const CAMPAIGN_UNAVAILABLE="料金を確認できません。時間をおいて再度お試しください。";
export const validCampaignVersion=(v:unknown):v is number=>typeof v==="number"&&Number.isInteger(v)&&v>=0&&v<=2147483647;
export function campaignState(value:unknown):CampaignState{
 const s=value as CampaignState;
 if(!s||typeof s.enabled!=="boolean"||!validCampaignVersion(s.version))throw Error("Invalid campaign state");
 return{enabled:s.enabled,version:s.version};
}
export function campaignAdminState(value:unknown):CampaignAdminState{
 const s=value as CampaignAdminState,state=campaignState(value),date=(v:unknown):v is string=>typeof v==="string"&&v.length<64&&Number.isFinite(Date.parse(v));
 if(!date(s.updated_at)||!Array.isArray(s.history)||s.history.length>10)throw Error("Invalid campaign history");
 const history=s.history.map(h=>{if(!h||typeof h.enabled!=="boolean"||!validCampaignVersion(h.version)||h.version<1||!date(h.changed_at))throw Error("Invalid campaign history");return{enabled:h.enabled,version:h.version,changed_at:h.changed_at};});
 return{...state,updated_at:s.updated_at,history};
}
export function campaignQuote(state:CampaignState){return{version:state.version,amountMinor:state.enabled?0:100};}
export function acceptsCampaignQuote(value:unknown,state:CampaignState){const q=value as ReturnType<typeof campaignQuote>;return Boolean(q&&q.version===state.version&&q.amountMinor===(state.enabled?0:100));}
export function offeredAmount(planId:string,state:CampaignState|null){const plan=salePlan(planId);return planId==="normal_1d"&&state?.enabled?0:plan?.amountMinor;}
