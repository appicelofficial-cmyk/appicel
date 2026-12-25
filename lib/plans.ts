import {POST_TEXT_LIMITS} from './post-text';
export const PLANS = {
 normal_1d:{label:'通常1日',amountMinor:100,currency:'usd',rentalDays:1,isPremium:false,descriptionMax:POST_TEXT_LIMITS.normalBody,linkMax:2,imageMax:2},
 normal_7d:{label:'通常7日',amountMinor:600,currency:'usd',rentalDays:7,isPremium:false,descriptionMax:POST_TEXT_LIMITS.normalBody,linkMax:2,imageMax:2},
 premium_1d:{label:'プレミアム1日',amountMinor:300,currency:'usd',rentalDays:1,isPremium:true,descriptionMax:POST_TEXT_LIMITS.premiumBody,linkMax:5,imageMax:5},
 premium_7d:{label:'プレミアム7日',amountMinor:1800,currency:'usd',rentalDays:7,isPremium:true,descriptionMax:POST_TEXT_LIMITS.premiumBody,linkMax:5,imageMax:5},
} as const;
export type PlanId=keyof typeof PLANS;
export function salePlan(id:unknown){return typeof id==='string'&&Object.hasOwn(PLANS,id)?PLANS[id as PlanId]:null;}
