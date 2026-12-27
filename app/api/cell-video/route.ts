import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { maintenanceResponse } from "../../../lib/maintenance";
import { isVideoId, VIDEO_BUCKET } from "../../../lib/video-policy";
export async function POST(request: Request) {
  const stopped = await maintenanceResponse("view"); if (stopped) return stopped;
  const headers = { "Cache-Control": "no-store" };
  try {
    const { cellId } = await request.json();
    if (!isVideoId(cellId)) return NextResponse.json({ error: "投稿が正しくありません。" }, { status: 400, headers });
    const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
    const { data, error } = await admin.rpc("play_cell_video", { p_cell: cellId });
    if (error) throw new Error();
    if (!data) return NextResponse.json({ error: "再生できる動画がありません。" }, { status: 404, headers });
    // Existing URLs live at most 60s; stop new access immediately after expiry/deletion.
    const seconds = Math.min(60, Math.floor((Date.parse(data.expires_at) - Date.now()) / 1000));
    if (seconds < 1) return NextResponse.json({ error: "掲載が終了しました。" }, { status: 404, headers });
    const signed = await admin.storage.from(VIDEO_BUCKET).createSignedUrl(data.path, seconds);
    if (signed.error || !signed.data) throw new Error();
    return NextResponse.json({ url: signed.data.signedUrl }, { headers });
  } catch { return NextResponse.json({ error: "動画を読み込めません。再度お試しください。" }, { status: 503, headers }); }
}
