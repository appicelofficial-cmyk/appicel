import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { checkoutServices } from "../../../lib/checkout";
import { collectVideoGarbage } from "../../../lib/video-garbage";
import { maintenanceResponse } from "../../../lib/maintenance";
export async function POST(request: Request) {
  const stopped = await maintenanceResponse("orders"); if (stopped) return stopped;
  const secret = process.env.VIDEO_CLEANUP_SECRET;
  if (!secret || secret.length < 32) return NextResponse.json({ error: "Cleanup not configured" }, { status: 503 });
  const supplied = Buffer.from(request.headers.get("authorization") || ""), expected = Buffer.from(`Bearer ${secret}`);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { admin, stripe } = checkoutServices();
    return NextResponse.json(await collectVideoGarbage(admin, stripe), { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Cleanup requires retry" }, { status: 503 }); }
}
