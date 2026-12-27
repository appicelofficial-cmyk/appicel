import { maintenanceResponse } from "../../../lib/maintenance";
import { initializeCheckoutOwner, sameOrigin } from "../../../lib/checkout-owner";
import { POSTING_UNAVAILABLE } from "../../../lib/posting-rate-limit";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const maintenance = await maintenanceResponse("public");
  if (maintenance) return maintenance;
  if (!sameOrigin(request)) return NextResponse.json({ error: "送信元を確認できません。" }, { status: 403 });
  try { return initializeCheckoutOwner(request); }
  catch { return NextResponse.json({ error: POSTING_UNAVAILABLE }, { status: 503 }); }
}
