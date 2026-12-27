"use client";
import {useLanguage} from "../../lib/language-client";
import {formatMoney} from "../../lib/money";
import {CAMPAIGN_UNAVAILABLE,type CampaignState} from "../../lib/release-campaign";
export default function CampaignOffer({campaign,error=false}:{campaign:CampaignState|null;error?:boolean}){
 const {t,locale}=useLanguage();
 if(!campaign)return <p role={error?"alert":"status"} className="my-3 text-sm text-zinc-400">{t(error?CAMPAIGN_UNAVAILABLE:"料金を確認中...")}</p>;
 if(!campaign.enabled)return null;
 return <section data-testid="campaign-offer" className="my-4 space-y-2 rounded-xl border border-emerald-700 bg-emerald-950/25 p-4 text-sm leading-6">
  <p className="font-bold text-emerald-300">{t("リリース記念で無料")}</p>
  <p><del className="text-zinc-400">{t("通常価格 {price}",{price:formatMoney(100,"usd",locale)})}</del> <span aria-hidden="true">→ </span><strong className="text-emerald-300">{formatMoney(0,"usd",locale)}</strong></p>
  <p>{t("無料掲載はStripe決済を使いません。")}</p><p>{t("無料投稿は同じブラウザ・接続元それぞれ24時間に3件までです。")}</p>
  <p className="text-xs text-zinc-400">{t("キャンペーンの終了日は未定です。終了後も無料で受け付けた投稿は24時間掲載され、後から請求されません。")}</p>
 </section>;
}
