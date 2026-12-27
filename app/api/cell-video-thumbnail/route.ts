import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { checkoutOwner, sameOrigin } from "../../../lib/checkout-owner";
import { maintenanceResponse } from "../../../lib/maintenance";
import { reservePostingAttempt } from "../../../lib/posting-rate-limit";
import { isVideoId, VIDEO_BUCKET } from "../../../lib/video-policy";
import { normalizeVideoThumbnail, THUMBNAIL_MAX_BYTES, videoThumbnailPath } from "../../../lib/video-thumbnail";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
export async function GET(request: Request) {
  const stopped = await maintenanceResponse("view"); if (stopped) return stopped;
  try {
    const id = new URL(request.url).searchParams.get("cellId");
    if (!isVideoId(id)) return new NextResponse(null, { status: 400, headers });
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    // Only use the authoritative paid/active predicate. No video playback URL is minted.
    const { data, error } = await admin.rpc("play_cell_video", { p_cell: id });
    if (error) throw error;
    if (!data) return new NextResponse(null, { status: 404, headers });
    const path = videoThumbnailPath(data.path), bucket = admin.storage.from(VIDEO_BUCKET);
    const info = await bucket.info(path);
    if (info.error || !info.data || info.data.contentType !== "image/jpeg") return new NextResponse(null, { status: 404, headers });
    const ttl = Math.min(60, Math.floor((Date.parse(data.expires_at) - Date.now()) / 1000));
    if (ttl < 1) return new NextResponse(null, { status: 404, headers });
    const signed = await bucket.createSignedUrl(path, ttl);
    if (signed.error || !signed.data) throw new Error();
    return NextResponse.redirect(signed.data.signedUrl, { status: 307, headers });
  } catch { return new NextResponse(null, { status: 503, headers }); }
}
export async function POST(request: Request) {
  const stopped = await maintenanceResponse("public"); if (stopped) return stopped;
  if (!sameOrigin(request)) return NextResponse.json({ error: "送信元を確認できません。" }, { status: 403, headers });
  try {
    const owner = checkoutOwner(request);
    if (!owner) return NextResponse.json({ error: "投稿フォームを開き直してください。" }, { status: 409, headers });
    const length = Number(request.headers.get("content-length"));
    if (length > THUMBNAIL_MAX_BYTES + 16384) return NextResponse.json({ error: "サムネイルが大きすぎます。" }, { status: 413, headers });
    const form = await request.formData(), id = form.get("id"), file = form.get("file");
    if (!isVideoId(id) || !(file instanceof File) || file.type !== "image/jpeg" || file.size > THUMBNAIL_MAX_BYTES) return NextResponse.json({ error: "サムネイルの形式・容量が正しくありません。" }, { status: 400, headers });
    const attempt = await reservePostingAttempt(request, "upload-cell-image"); if (!attempt.ok) return attempt.response;
    const { data, error } = await attempt.admin.rpc("inspect_video_upload", { p_id: id, p_owner: owner });
    if (error) throw error;
    if (!data) return NextResponse.json({ error: "この動画のサムネイルは変更できません。" }, { status: 409, headers });
    let image;
    try { image = await normalizeVideoThumbnail(Buffer.from(await file.arrayBuffer())); }
    catch { return NextResponse.json({ error: "正しいJPEGサムネイルを作成できません。" }, { status: 400, headers }); }
    const path = videoThumbnailPath(data.path), bucket = attempt.admin.storage.from(VIDEO_BUCKET);
    const saved = await bucket.upload(path, image, { contentType: "image/jpeg", upsert: false, cacheControl: "60" });
    if (saved.error) {
      // Lost responses and retries must never overwrite a thumbnail already in use.
      const existing = await bucket.info(path);
      if (existing.error || existing.data?.contentType !== "image/jpeg") throw new Error();
    }
    const marked = await attempt.admin.rpc("mark_video_thumbnail", { p_id: id, p_owner: owner });
    if (marked.error || marked.data !== true) throw new Error();
    return NextResponse.json({ ok: true }, { headers });
  } catch { return NextResponse.json({ error: "サムネイルを保存できません。入力を保持して再度お試しください。" }, { status: 503, headers }); }
}
