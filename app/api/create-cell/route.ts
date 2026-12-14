import { POST_TEXT_LIMITS, validatePostText } from "../../../lib/post-text";
import { checkoutOwner } from "../../../lib/checkout-owner";
import { maintenanceResponse } from "../../../lib/maintenance";
import { rpc } from "../../../lib/checkout";
import { POSTING_UNAVAILABLE, reservePostingAttempt } from "../../../lib/posting-rate-limit";
import { validatePostLinks } from "../../../lib/post-links";
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import {hashDeletePassword, validNewDeletePassword} from "../../../lib/delete-password";

const PLANS = {
  normal_free_1d: {
    label: "リリース記念：通常1日無料",
    priceYen: 0,
    rentalDays: 1,
    isPremium: false,
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  normal_1d: {
    label: "通常1日",
    priceYen: 100,
    rentalDays: 1,
    isPremium: false,
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  normal_7d: {
    label: "通常7日",
    priceYen: 600,
    rentalDays: 7,
    isPremium: false,
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  normal_30d: {
    label: "通常30日",
    priceYen: 2500,
    rentalDays: 30,
    isPremium: false,
    descriptionMax: POST_TEXT_LIMITS.normalBody,
    linkMax: 2,
    imageMax: 2,
  },
  premium_1d: {
    label: "プレミアム1日",
    priceYen: 250,
    rentalDays: 1,
    isPremium: true,
    descriptionMax: POST_TEXT_LIMITS.premiumBody,
    linkMax: 5,
    imageMax: 5,
  },
  premium_7d: {
    label: "プレミアム7日",
    priceYen: 1500,
    rentalDays: 7,
    isPremium: true,
    descriptionMax: POST_TEXT_LIMITS.premiumBody,
    linkMax: 5,
    imageMax: 5,
  },
  premium_30d: {
    label: "プレミアム30日",
    priceYen: 6000,
    rentalDays: 30,
    isPremium: true,
    descriptionMax: POST_TEXT_LIMITS.premiumBody,
    linkMax: 5,
    imageMax: 5,
  },
} as const;

type PlanId = keyof typeof PLANS;


async function countFreePosts(
  supabaseAdmin: any,
  viewerId: string,
  ipHash: string,
  legacyFreePostIpHash: string
) {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  const { count: viewerCount, error: viewerError } = await supabaseAdmin
    .from("free_cell_posts")
    .select("id", { count: "exact", head: true })
    .eq("viewer_id", viewerId)
    .gte("created_at", since);

  const { count: ipCount, error: ipError } = await supabaseAdmin
    .from("free_cell_posts")
    .select("id", { count: "exact", head: true })
    .in("ip_hash", [ipHash, legacyFreePostIpHash])
    .gte("created_at", since);

  if (viewerError || ipError || viewerCount == null || ipCount == null) {
    throw new Error("Daily limit unavailable");
  }
  return Math.max(viewerCount, ipCount);
}

export async function POST(request: Request) {
  const maintenance = maintenanceResponse("public");
  if (maintenance) return maintenance;
  try {
    const body = await request.json();
    if (body.videoId != null || body.videos != null) return NextResponse.json({ error: "動画はプレミアム投稿限定です。" }, { status: 400 });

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
      link_type,
      link_url,
      images,
      image_url,
      original_image_url,
      commentsDisabled,
    } = body;

    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 31 || y < 0 || y > 31) {
      return NextResponse.json({ error: "セルの座標が正しくありません。" }, { status: 400 });
    }
    const selectedPlanId = String(planId || "normal_free_1d") as PlanId;
    const plan = PLANS[selectedPlanId];

    if (!plan) {
      return NextResponse.json(
        { error: "プランが正しくありません" },
        { status: 400 }
      );
    }

    if (plan.priceYen > 0) {
      return NextResponse.json(
        { error: "有料プランはStripe決済実装後に利用できます" },
        { status: 400 }
      );
    }

    const checkedText = validatePostText({title,author,description},plan.isPremium);
    if (!checkedText.ok) return NextResponse.json({error:checkedText.error},{status:400});
    const {title:finalTitle,author:finalAuthor,description:finalDescription} = checkedText.values;

    if (deletePassword != null && typeof deletePassword !== "string") return NextResponse.json({error: "入力内容を確認してください。"}, {status: 400});
    const finalDeletePassword = String(deletePassword || "").trim();

    const rawLinks = Array.isArray(links)
      ? links
      : [
          {
            link_type,
            link_url,
          },
        ];

    const checkedLinks = validatePostLinks(rawLinks);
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

    const rawImages = Array.isArray(images)
      ? images
      : [
          {
            image_url,
            original_image_url,
          },
        ];

    const finalImages = rawImages
      .map((image: any, index: number) => ({
        image_url: String(image.image_url || "").trim(),
        original_image_url: String(
          image.original_image_url || image.image_url || ""
        ).trim(),
        sort_order: index,
      }))
      .filter((image: any) => image.image_url && image.original_image_url);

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

    const finalViewerId = String(viewerId || "").trim();
    if (!finalViewerId) {
      return NextResponse.json({ error: "viewer_id がありません" }, { status: 400 });
    }
    const attempt = await reservePostingAttempt(request, "create-cell");
    if (!attempt.ok) return attempt.response;
    const { admin: supabaseAdmin, ipHash } = attempt;

    if (selectedPlanId === "normal_free_1d") {
      const freePostCount = await countFreePosts(
        supabaseAdmin,
        finalViewerId,
        ipHash,
        attempt.legacyFreePostIpHash
      );

      if (freePostCount >= 3) {
        return NextResponse.json(
          { error: "無料通常1日セルは1人1日3回までです" },
          { status: 429 }
        );
      }
    }

    const firstLink = finalLinks[0];
    const firstImage = finalImages[0];
    const salt = finalDeletePassword ? randomBytes(16).toString("hex") : null;
    const result = await rpc(supabaseAdmin, "save_free_cell", {
      p_payload: {
        slot_id: body.slotId, x, y, title: finalTitle, author: finalAuthor, description: finalDescription,
        link_type: firstLink?.link_type || null, link_url: firstLink?.link_url || null,
        image_url: firstImage.image_url, original_image_url: firstImage.original_image_url,
        has_delete_password: Boolean(finalDeletePassword), plan_id: selectedPlanId,
        is_premium: plan.isPremium, price_yen: plan.priceYen, rental_days: plan.rentalDays,
        viewer_id: finalViewerId, comments_enabled: true, links: finalLinks, images: finalImages,
      },
      p_edit_owner: checkoutOwner(request), p_ip_hash: ipHash, p_password_hash: salt ? await hashDeletePassword(finalDeletePassword, salt) : null, p_salt: salt,
    });
    if (result.status === "daily_limit") return NextResponse.json({ error: "無料通常1日セルは1人1日3回までです。" }, { status: 429 });
    if (result.status === "editing_conflict") return NextResponse.json({ code: "editing_conflict", error: "ほかのユーザーが編集中です。入力を保持して別の空きセルを選べます。" }, { status: 409 });
    if (result.status === "busy") return NextResponse.json({ code: "cell_busy", error: "このセルは投稿済み、または決済手続き中です。" }, { status: 409 });
    if (result.status !== "created") throw new Error("Save unavailable");
    return NextResponse.json({ ok: true, cellId: result.cell_id });
  } catch {
    return NextResponse.json({ error: POSTING_UNAVAILABLE }, { status: 503 });
  }
}
