import {releaseCampaign} from "../../../lib/campaign-store";
import {acceptsCampaignQuote,CAMPAIGN_PRICE_CHANGED} from "../../../lib/release-campaign";
import {sameOrigin} from "../../../lib/checkout-owner";
import {boundedJson,BodyError} from "../../../lib/bounded-json";
import { validatePostText } from "../../../lib/post-text";
import { maintenanceResponse } from "../../../lib/maintenance";
import { checkoutOwner } from "../../../lib/checkout-owner";
import { attachSession, checkoutParams, findCheckoutSession, rpc, settleCheckout } from "../../../lib/checkout";
import { POSTING_UNAVAILABLE, reservePostingAttempt } from "../../../lib/posting-rate-limit";
import { validatePostLinks } from "../../../lib/post-links";
import { NextResponse } from "next/server";
import { isLocale } from "../../../lib/i18n";
import { randomBytes } from "node:crypto";
import {hashDeletePassword, validNewDeletePassword} from "../../../lib/delete-password";

import {salePlan} from '../../../lib/plans';
import {stripeClient, stripeSecretKey, expectedStripeLivemode, orderInStripeEnvironment} from '../../../lib/stripe-config';


export async function POST(request: Request) {
  const maintenance = await maintenanceResponse("public");
  if (maintenance) return maintenance;
  try {
    if(!sameOrigin(request))return NextResponse.json({error:"送信元を確認できません。"},{status:403});
    const body = await boundedJson(request,131072);

    const {
      x,
      y,
      title,
      author,
      description,
      deletePassword,
      planId,
      viewerId,
      links,
      images,
      commentsDisabled,
    } = body;

    const owner = checkoutOwner(request);
    if (!owner) return NextResponse.json({ error: "決済の準備をやり直してください。" }, { status: 409 });
    if (typeof x!=="number" || typeof y!=="number" || !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 31 || y < 0 || y > 31 ||
        typeof body.checkoutAttemptId !== "string" || !/^[a-zA-Z0-9-]{16,80}$/.test(body.checkoutAttemptId)) {
      return NextResponse.json({ error: "セルまたは決済リクエストが正しくありません。" }, { status: 400 });
    }
    const selectedPlanId = String(planId || "");
    const plan = salePlan(selectedPlanId);

    if (!plan) {
      return NextResponse.json(
        { error: "プランが正しくありません" },
        { status: 400 }
      );
    }

    if (plan.amountMinor <= 0) {
      return NextResponse.json(
        { error: "無料プランは決済不要です" },
        { status: 400 }
      );
    }

    if (body.videos != null || (body.videoId != null && (!plan.isPremium || typeof body.videoId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.videoId)))) {
      return NextResponse.json({ error: "動画はプレミアム限定・アップロード済みの1本だけ添付できます。" }, { status: 400 });
    }
    const checkedText = validatePostText({title,author,description},plan.isPremium);
    if (!checkedText.ok) return NextResponse.json({error:checkedText.error},{status:400});
    const {title:finalTitle,author:finalAuthor,description:finalDescription} = checkedText.values;

    if (deletePassword != null && typeof deletePassword !== "string") return NextResponse.json({error: "入力内容を確認してください。"}, {status: 400});
    const finalDeletePassword = String(deletePassword || "").trim();

    if (!finalTitle) {
      return NextResponse.json(
        { error: "タイトルを入力してください" },
        { status: 400 }
      );
    }

    if (finalDeletePassword && !validNewDeletePassword(finalDeletePassword)) {
      return NextResponse.json(
        { error: "削除用パスワードは12〜128文字にしてください" },
        { status: 400 }
      );
    }

    const checkedLinks = validatePostLinks((Array.isArray(links) ? links : [{ link_type: body.link_type, link_url: body.link_url }]));
    if (!checkedLinks.ok) {
      return NextResponse.json({ error: checkedLinks.error }, { status: 400 });
    }
    const finalLinks = checkedLinks.links;

    if (finalLinks.length > plan.linkMax) {
      return NextResponse.json(
        { error: `リンクは最大${plan.linkMax}個までです` },
        { status: 400 }
      );
    }

    const finalImages = Array.isArray(images)
      ? images
          .map((value: unknown, index: number) => {
            const image = value && typeof value === "object" ? value as Record<string,unknown> : {};
            return {
            image_url: String(image.image_url || "").trim(),
            original_image_url: String(
              image.original_image_url || image.image_url || ""
            ).trim(),
            sort_order: index,
          };
          })
          .filter((image) => image.image_url && image.original_image_url)
      : [];

    if (finalImages.length === 0) {
      return NextResponse.json(
        { error: "画像を選択してください" },
        { status: 400 }
      );
    }

    if (finalImages.length > plan.imageMax) {
      return NextResponse.json(
        { error: `画像は最大${plan.imageMax}枚までです` },
        { status: 400 }
      );
    }

    const campaign=selectedPlanId==="normal_1d"?await releaseCampaign():null;
    if(campaign&&!acceptsCampaignQuote(body.priceQuote,campaign))return NextResponse.json({code:"pricing_changed",error:CAMPAIGN_PRICE_CHANGED},{status:409});
    const isFree=Boolean(campaign?.enabled);
    const configuredKey = isFree ? "free" : stripeSecretKey();
    if (!configuredKey) {
      return NextResponse.json({ error: POSTING_UNAVAILABLE }, { status: 503 });
    }
    const attempt = await reservePostingAttempt(request, isFree?"create-cell":"create-checkout-session");
    if (!attempt.ok) return attempt.response;
    const supabaseAdmin = attempt.admin;

    const firstLink = finalLinks[0];
    const firstImage = finalImages[0];

    const commentsEnabled = plan.isPremium
      ? !Boolean(commentsDisabled)
      : true;

    const cellPayload = {
      display_locale: isLocale(body.locale) ? body.locale : "ja",
      slot_id: body.slotId,
      video_id: body.videoId || null,
      x,
      y,
      title: finalTitle,
      author: finalAuthor,
      description: finalDescription,
      link_type: firstLink?.link_type || null,
      link_url: firstLink?.link_url || null,
      image_url: firstImage.image_url,
      original_image_url: firstImage.original_image_url,
      has_delete_password: Boolean(finalDeletePassword),
      plan_id: selectedPlanId,
      plan_label: plan.label,
      is_premium: plan.isPremium,
      price_yen: 0,
      amount_minor: isFree?0:plan.amountMinor,
      ...(campaign?{release_campaign_version:campaign.version}:{}),
      currency: plan.currency,
      ...(isFree?{}:{payment_livemode:expectedStripeLivemode()}),
      rental_days: plan.rentalDays,
      viewer_id: String(viewerId || "").trim(),
      comments_enabled: commentsEnabled,
      links: finalLinks,
      images: finalImages,
    };

    let passwordHash = null;
    let passwordSalt = null;

    if (finalDeletePassword) {
      passwordSalt = randomBytes(16).toString("hex");
      passwordHash = await hashDeletePassword(finalDeletePassword, passwordSalt);
    }

    if(isFree&&campaign){
      const result=await rpc(supabaseAdmin,"publish_release_cell",{p_payload:cellPayload,p_owner_hash:owner,p_ip_hash:attempt.ipHash,p_request_key:body.checkoutAttemptId,p_expected_version:campaign.version,p_password_hash:passwordHash,p_salt:passwordSalt});
      if(result.status==="created")return NextResponse.json({ok:true,status:"created",cellId:result.cell_id},{headers:{"Cache-Control":"no-store"}});
      if(result.status==="pricing_changed")return NextResponse.json({code:"pricing_changed",error:CAMPAIGN_PRICE_CHANGED},{status:409});
      if(result.status==="daily_limit")return NextResponse.json({code:"daily_limit",error:"無料投稿は同じブラウザ・接続元それぞれ24時間に3件までです。"},{status:429});
      if(result.status==="editing_conflict")return NextResponse.json({code:"editing_conflict",error:"ほかのユーザーが編集中です。入力を保持して別の空きセルを選べます。"},{status:409});
      return NextResponse.json({code:result.status==="busy"?"cell_busy":result.status,error:result.status==="owner_limit"?"決済中のセルがあります。先に再開またはキャンセルしてください。":"このセルは投稿済み、または決済手続き中です。"},{status:409});
    }
    const stripe=stripeClient();
    const reserved = await rpc(supabaseAdmin, "reserve_checkout_cell", {
      p_payload: cellPayload, p_owner_hash: owner, p_ip_hash: attempt.ipHash,
      p_request_key: body.checkoutAttemptId,
      p_origin: new URL(request.url).origin,
      p_password_hash: passwordHash, p_salt: passwordSalt,
    });
    if(reserved.status==="pricing_changed")return NextResponse.json({code:"pricing_changed",error:CAMPAIGN_PRICE_CHANGED},{status:409});
    if (reserved.status === "video_preparing") return NextResponse.json({ code: "video_preparing", error: "動画とサムネイルの準備完了後に再試行してください。" }, { status: 409 });
    if (reserved.status === "video_conflict") return NextResponse.json({ code: "video_conflict", error: "動画を再準備してください。入力内容は保持しています。" }, { status: 409 });
    if (reserved.status === "editing_conflict") return NextResponse.json({ code: "editing_conflict", error: "ほかのユーザーが編集中です。入力を保持して別の空きセルを選べます。" }, { status: 409 });
    if (!reserved.order) {
      const message = reserved.status === "owner_limit" ? "決済中のセルがあります。先に再開またはキャンセルしてください。"
        : reserved.status === "ip_limit" ? "同じ接続元で決済中のセルが多くなっています。しばらくお待ちください。"
        : "このセルは投稿済み、または決済手続き中です。";
      return NextResponse.json({ code: reserved.status === "busy" ? "cell_busy" : reserved.status, error: message }, { status: 409 });
    }
    const order = reserved.order;
    if (!orderInStripeEnvironment(order)) return NextResponse.json({code:"payment_environment_changed",error:"この決済は終了しています。決済状況を確認してください。"},{status:409});
    let session = reserved.status === "existing" ? await findCheckoutSession(stripe, order) : null;
    if (!session) {
      const expiresAt = Math.floor(Date.parse(order.checkout_expires_at) / 1000);
      // Never retry creation outside its initial window, even after Stripe prunes its key.
      if (Date.now() / 1000 > expiresAt - 1805 || order.status !== "pending") {
        return NextResponse.json({ error: "決済状況を確認中です。決済中セルの確認から再開してください。" }, { status: 409 });
      }
      session = await stripe.checkout.sessions.create(checkoutParams(order), {
        idempotencyKey: `appicel-checkout-${order.id}`,
      });
    }
    await attachSession(supabaseAdmin, order, session);
    if (session.payment_status === "paid") {
      const result = await settleCheckout(supabaseAdmin, stripe, order, session);
      return NextResponse.json({ ok: true, status: result.status });
    }
    if (session.status !== "open" || !session.url) {
      return NextResponse.json({ error: "この決済は終了しています。決済状況を確認してください。" }, { status: 409 });
    }
    return NextResponse.json({ ok: true, url: session.url });
  } catch (error) {
    if(error instanceof BodyError)return NextResponse.json({error:"入力内容または容量を確認してください。"},{status:error.status});
    return NextResponse.json({ error: POSTING_UNAVAILABLE }, { status: 503 });
  }
}
