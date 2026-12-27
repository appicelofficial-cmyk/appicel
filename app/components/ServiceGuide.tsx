"use client";
import Link from "next/link";
import {useLanguage} from "../../lib/language-client";
import {VIDEO_HELP} from "../../lib/video-policy";

const STEPS=[
 ["盤面を見る","通常の盤面は指で移動・拡大できます。セルを押すと投稿の詳細を開きます。"],
 ["片手で閲覧する","スマホでは片手モードで4列表示に切り替え、縦スクロールできます。新着順と直近24時間のPV順を選べます。"],
 ["投稿する","空きセルを選び、プラン・タイトル・本文・画像を入力します。有料プランはStripeで決済後に掲載されます。"],
 ["動画を添付する",VIDEO_HELP],
 ["投稿を削除する","投稿時に削除用パスワードを設定すると、詳細画面から期限前に削除できます。パスワードはご自身で保管してください。"],
] as const;

export default function ServiceGuide(){
 const {t}=useLanguage();
 return <div className="mt-6 space-y-8">
  <div className="space-y-4 text-sm leading-7 text-zinc-300">
   <p>{t("Appicelは、32×32・全1,024セルの盤面に、画像・文章・リンクを期間限定で掲載できるサービスです。気になるセルを開いて、さまざまな投稿を閲覧できます。")}</p>
   <p>{t("閲覧は無料です。投稿は空きセルを選んでプランを購入すると掲載され、期間が終わると盤面から取り下げられます。")}</p>
   <p>{t("Appicelは、どなたでも会員登録なしで閲覧・投稿できます。アカウントの作成やログインは一切不要です。")}</p>
   <p>{t("通常1日プランは、リリース記念キャンペーン中に限り無料で投稿できます。")}</p>
   <Link href="/pricing" className="inline-flex min-h-11 items-center rounded-lg border border-zinc-600 px-4 font-semibold text-white hover:bg-zinc-800">{t("料金表を見る")}</Link>
  </div>
  <h2 className="border-t border-zinc-800 pt-6 text-xl font-bold">{t("簡単な使い方")}</h2>
  <ol className="space-y-7">{STEPS.map(([heading,body],index)=><li key={heading} className="flex gap-3">
   <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-zinc-600 text-sm text-zinc-300">{index+1}</span>
   <section className="min-w-0"><h3 className="mb-2 text-lg font-semibold">{t(heading)}</h3><p className="text-sm leading-7 text-zinc-300">{t(body)}</p>{heading==="動画を添付する"&&<p className="mt-2 text-sm text-zinc-400">{t("動画はプレミアム投稿限定です。")}</p>}</section>
  </li>)}</ol>
 </div>;
}
