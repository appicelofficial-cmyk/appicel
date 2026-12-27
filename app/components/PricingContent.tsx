"use client";
import Link from "next/link";
import {useReleaseCampaign} from "../../lib/campaign-client";
import CampaignOffer from "./CampaignOffer";
import {useLanguage} from "../../lib/language-client";
import {PLANS} from "../../lib/plans";
import {formatMoney} from "../../lib/money";
import {POST_TEXT_LIMITS} from "../../lib/post-text";
import {VIDEO_HELP} from "../../lib/video-policy";

const GROUPS=[
 {name:"通常プラン",day:PLANS.normal_1d,week:PLANS.normal_7d},
 {name:"プレミアムプラン",day:PLANS.premium_1d,week:PLANS.premium_7d},
] as const;

export default function PricingContent(){
 const {t,locale}=useLanguage();
 const {campaign,campaignError}=useReleaseCampaign();
 return <div className="mt-6 space-y-8 text-sm leading-7 text-zinc-300">
  <p>{t("各料金は1セルあたりの支払総額です。米ドル（USD）で決済します。")}</p>
  <CampaignOffer campaign={campaign} error={campaignError}/>
  <div className="grid gap-5 sm:grid-cols-2">{GROUPS.map(({name,day,week})=><section key={name} className={`min-w-0 rounded-2xl border p-5 ${day.isPremium?"border-amber-700 bg-amber-950/15":"border-zinc-700 bg-zinc-900/60"}`}>
   <h2 className="text-xl font-bold text-white">{t(name)}</h2>
   <dl className="my-5 space-y-3 border-b border-zinc-700 pb-5">{[day,week].map(plan=><div key={plan.label} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"><dt>{plan.rentalDays===1?t("1日（24時間）"):t("{days}日（{hours}時間）",{days:plan.rentalDays,hours:plan.rentalDays*24})}</dt><dd className="text-xl font-bold text-white" dir="ltr">{!plan.isPremium&&plan.rentalDays===1&&campaign?.enabled?<><del className="text-base font-normal text-zinc-400">{formatMoney(plan.amountMinor,plan.currency,locale)}</del><span className="ms-2 text-emerald-300">{formatMoney(0,plan.currency,locale)}</span></>:formatMoney(plan.amountMinor,plan.currency,locale)}</dd></div>)}</dl>
   <ul className="space-y-2">
    <li>{t("画像：最大{count}枚",{count:day.imageMax})}</li>
    <li>{t("リンク：最大{count}件",{count:day.linkMax})}</li>
    <li>{t("本文：{count}文字まで",{count:day.descriptionMax})}</li>
    <li>{t(day.isPremium?"動画：MP4を1本まで":"動画：添付不可")}</li>
    <li>{t(day.isPremium?"コメント：受付・停止を選択可能":"コメント：常に受付")}</li>
   </ul>
   {day.isPremium&&<p className="mt-4 border-t border-zinc-700 pt-4 text-xs leading-6 text-zinc-400">{t(VIDEO_HELP)}</p>}
  </section>)}</div>
  <section className="space-y-3"><h2 className="text-lg font-semibold text-white">{t("プラン共通の条件")}</h2>
   <p>{t("投稿者名は{author}文字、タイトルは{title}文字まで。文字数は、言語を問わず見た目の文字のまとまりで数えます。",{author:POST_TEXT_LIMITS.author,title:POST_TEXT_LIMITS.title})}</p>
   <p>{t("1日＝24時間、7日＝168時間。掲載が確定してから期間を計算し、自動更新・継続課金はありません。")}</p>
   <p>{t("30日プランは提供していません。")}</p>
   <p>{t("閲覧数、リンクのクリック数、集客などの効果は保証しません。")}</p>
   <p>{t("カード会社等の為替換算・手数料がかかる場合があります。")}</p>
  </section>
  <section className="rounded-xl border border-zinc-700 p-4"><h2 className="mb-2 font-semibold text-white">{t("キャンセル・返金")}</h2>
   <p>{t("購入者都合の決済後のキャンセルは原則返金できません。掲載できなかった場合の返金条件は、特定商取引法に基づく表記をご確認ください。")}</p>
   <Link href="/legal" className="mt-2 inline-flex min-h-11 items-center underline">{t("特定商取引法に基づく表記")}</Link>
  </section>
 </div>;
}
