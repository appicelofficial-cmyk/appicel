"use client";
import {LanguageSelector,useLanguage} from "../../lib/language-client";
import {INFORMATION_LINKS,type InformationSection} from "../../lib/site-information";
import SiteMenu from "./SiteMenu";
import LegalDocument from "./LegalDocument";
import {legalCopy} from "../../lib/legal-copy";
import {businessInformation} from "../../lib/business-information";

const GUIDE=[
 ["盤面を見る","通常の盤面は指で移動・拡大できます。セルを押すと投稿の詳細を開きます。"],
 ["片手で閲覧する","スマホでは片手モードで4列表示に切り替え、縦スクロールできます。新着順と直近24時間のPV順を選べます。"],
 ["投稿する","空きセルを選び、プラン・タイトル・本文・画像を入力します。有料プランはStripeで決済後に掲載されます。"],
 ["動画を添付する","MP4（H.264・AACまたは音声なし）、20MB以下・60秒以内・1本。盤面には添付画像1枚目を表示します。"],
 ["投稿を削除する","投稿時に削除用パスワードを設定すると、詳細画面から期限前に削除できます。パスワードはご自身で保管してください。"],
] as const;
// Business identity, contact details and legal policies require the operator's
// supplied text. These draft pages deliberately contain no invented identity.
export default function InformationPage({section}:{section:InformationSection}){
 const {t,locale}=useLanguage(),entry=INFORMATION_LINKS.find(l=>l.section===section)!;
 return <main className="min-h-screen bg-black pb-12 text-white">
  <header dir="ltr" className="grid h-[70px] grid-cols-[76px_minmax(0,1fr)_76px] items-center px-3 md:px-4">
   <div className="justify-self-start"><SiteMenu/></div><a href="/" className="text-center text-3xl font-bold md:text-4xl">Appicel</a><div className="justify-self-end"><LanguageSelector compact/></div>
  </header>
  <article className="mx-auto max-w-2xl px-5 pt-6">
   <a href="/" className="inline-flex min-h-11 items-center text-sm text-zinc-400 underline">{t("盤面に戻る")}</a>
   <h1 className="mt-4 text-2xl font-bold">{t(entry.title)}</h1>
   {section==="guide"?<div className="mt-6 space-y-7">{GUIDE.map(([heading,body])=><section key={heading}><h2 className="mb-2 text-lg font-semibold">{t(heading)}</h2><p className="text-sm leading-7 text-zinc-300">{t(body)}</p>{heading==="動画を添付する"&&<p className="mt-2 text-sm text-zinc-400">{t("動画はプレミアム投稿限定です。")}</p>}</section>)}</div>:<>
    <p role="status" className="my-6 rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-sm leading-7 text-amber-200">{t("このページは確認用の案です。空欄の情報は確定後に記入します。")}</p>
    {section==="contact"?<dl className="divide-y divide-zinc-800">{[["メールアドレス",businessInformation.email],["受付時間",businessInformation.supportHours]].map(([label,value])=><div key={label} className="py-4"><dt className="mb-2 font-semibold">{t(label)}</dt><dd aria-label={value||t("未入力")} className="min-h-7 border-b border-zinc-700 text-sm">{value}</dd></div>)}</dl>:<>
      {locale!=="ja"&&<p className="mb-5 text-sm text-zinc-400">{t("法的文書の本文は日本語で表示しています。")}</p>}
      <LegalDocument text={legalCopy[section]} blankLabel={t("未入力")}/>
    </>}
   </>}
   <nav aria-label={t("サイト情報")} className="mt-10 flex flex-wrap gap-x-5 gap-y-3 border-t border-zinc-800 pt-6 text-sm text-zinc-400">{INFORMATION_LINKS.filter(l=>l.section!==section).map(l=><a key={l.href} href={l.href} className="underline">{t(l.title)}</a>)}</nav>
  </article>
 </main>;
}
