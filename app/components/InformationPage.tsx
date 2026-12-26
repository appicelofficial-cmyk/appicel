"use client";
import Link from "next/link";
import {LanguageSelector,useLanguage} from "../../lib/language-client";
import {INFORMATION_LINKS,type InformationSection} from "../../lib/site-information";
import SiteMenu from "./SiteMenu";
import LegalDocument from "./LegalDocument";
import {legalCopy} from "../../lib/legal-copy";
import {businessInformation} from "../../lib/business-information";
import ServiceGuide from "./ServiceGuide";
import PricingContent from "./PricingContent";

// Business identity, contact details and legal policies require the operator's
// supplied text. These draft pages deliberately contain no invented identity.
export default function InformationPage({section}:{section:InformationSection}){
 const {t,locale}=useLanguage(),entry=INFORMATION_LINKS.find(l=>l.section===section)!;
 return <main className="min-h-screen bg-black pb-12 text-white">
  <header dir="ltr" className="grid h-[70px] grid-cols-[76px_minmax(0,1fr)_76px] items-center px-3 md:px-4">
   <div className="justify-self-start"><SiteMenu/></div><Link href="/" className="text-center text-3xl font-bold md:text-4xl">Appicel</Link><div className="justify-self-end"><LanguageSelector compact/></div>
  </header>
  <article className="mx-auto max-w-2xl px-5 pt-6">
   <Link href="/" className="inline-flex min-h-11 items-center text-sm text-zinc-400 underline">{t("盤面に戻る")}</Link>
   <h1 className="mt-4 text-2xl font-bold">{t(entry.title)}</h1>
   {section==="guide"?<ServiceGuide/>:section==="pricing"?<PricingContent/>:<>
    {section!=="contact"&&<p role="status" className="my-6 rounded-xl border border-amber-900 bg-amber-950/30 p-4 text-sm leading-7 text-amber-200">{t("このページは確認用の案です。空欄の情報は確定後に記入します。")}</p>}
    {section==="contact"?<div className="mt-6"><p className="text-sm leading-7 text-zinc-300">{t("お問い合わせ・掲載の不具合・返金のご相談は、メールでご連絡ください。電話は常時応答できません。")}</p><dl className="divide-y divide-zinc-800">{[["メールアドレス",businessInformation.email],["受付時間",businessInformation.supportHours]].map(([label,value])=><div key={label} className="py-4"><dt className="mb-2 font-semibold">{t(label)}</dt><dd aria-label={value||t("未入力")} className="min-h-7 border-b border-zinc-700 text-sm">{label==="メールアドレス"&&value?<a href={`mailto:${value}`} className="break-all underline">{value}</a>:value}</dd></div>)}</dl></div>:<>
      {locale!=="ja"&&<p className="mb-5 text-sm text-zinc-400">{t("法的文書の本文は日本語で表示しています。")}</p>}
      <LegalDocument text={legalCopy[section]} blankLabel={t("未入力")}/>
    </>}
   </>}
   <nav aria-label={t("サイト情報")} className="mt-10 flex flex-wrap gap-x-5 gap-y-3 border-t border-zinc-800 pt-6 text-sm text-zinc-400">{INFORMATION_LINKS.filter(l=>l.section!==section).map(l=><a key={l.href} href={l.href} className="underline">{t(l.title)}</a>)}</nav>
  </article>
 </main>;
}
