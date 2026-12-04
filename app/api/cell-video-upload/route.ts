import { NextResponse } from "next/server";
import { checkoutOwner, sameOrigin } from "../../../lib/checkout-owner";
import { reservePostingAttempt } from "../../../lib/posting-rate-limit";
import { maintenanceResponse } from "../../../lib/maintenance";
import { isVideoId, VIDEO_BUCKET, VIDEO_MAX_BYTES, videoFileError } from "../../../lib/video-policy";
import { inspectStoredVideo } from "../../../lib/video-metadata";
import { rpc } from "../../../lib/checkout";

export const runtime = "nodejs";
export async function POST(request: Request) {
  const stopped = maintenanceResponse("public"); if (stopped) return stopped;
  if (!sameOrigin(request)) return NextResponse.json({ error: "送信元を確認できません。" }, { status: 403 });
  try {
    const owner = checkoutOwner(request);
    if (!owner) return NextResponse.json({ error: "投稿フォームを開き直してください。" }, { status: 409 });
    const body = await request.json();
    if (!["premium_1d", "premium_7d", "premium_30d"].includes(body.planId)) return NextResponse.json({ error: "動画はプレミアム投稿限定です。" }, { status: 400 });
    if (!["issue", "complete"].includes(body.action) || body.conversion !== undefined) return NextResponse.json({ error: "現在はMP4形式のみ投稿できます。" }, { status: 400 });
    if (body.action === "issue") {
      const error = videoFileError({ name: body.name, type: body.type, size: body.size });
      if (error || !isVideoId(body.requestId)) return NextResponse.json({ error: error || "動画情報が正しくありません。" }, { status: 400 });
    } else if (!isVideoId(body.id)) return NextResponse.json({ error: "動画情報が正しくありません。" }, { status: 400 });
    // Share the existing upload IP budget; no new unbounded public upload endpoint.
    const attempt = await reservePostingAttempt(request, "upload-cell-image");
    if (!attempt.ok) return attempt.response;
    const admin = attempt.admin, bucket = admin.storage.from(VIDEO_BUCKET);
    if (body.action === "issue") {
      const asset = await rpc(admin, "create_video_upload", { p_owner: owner, p_request: body.requestId, p_size: body.size });
      const { data, error } = await bucket.createSignedUploadUrl(asset.path, { upsert: false });
      if (error || !data) throw new Error();
      return NextResponse.json({ id: asset.id, path: asset.path, token: data.token }, { headers: { "Cache-Control": "no-store" } });
    }
    const asset = await rpc(admin, "inspect_video_upload", { p_id: body.id, p_owner: owner });
    const info = await bucket.info(asset.path);
    if (info.error || !info.data || typeof info.data.size !== "number" || !Number.isSafeInteger(info.data.size) || info.data.size < 1 || info.data.size > VIDEO_MAX_BYTES || info.data.size !== asset.expected_size || info.data.contentType !== "video/mp4") return NextResponse.json({ error: "動画の形式・容量を確認できません。選び直してください。" }, { status: 400 });
    const signed = await bucket.createSignedUrl(asset.path, 60);
    if (signed.error || !signed.data) throw new Error();
    let metadata;
    try { metadata = await inspectStoredVideo(signed.data.signedUrl, info.data.size); }
    catch { return NextResponse.json({ error: "このMP4はそのまま投稿できません。H.264・AACまたは音声なし、20MB以下・60秒以内のMP4を選んでください。" }, { status: 400 }); }
    if (await rpc(admin, "complete_video_upload", { p_id: body.id, p_owner: owner, p_duration: metadata.duration }) !== true) throw new Error();
    return NextResponse.json({ id: asset.id, ready: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "動画の準備を完了できません。入力を保持して再度お試しください。" }, { status: 503 });
  }
}

