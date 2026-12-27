import { maintenanceResponse } from "../../../lib/maintenance";
import { NextResponse } from "next/server";
import { checkoutServices, settleCheckout } from "../../../lib/checkout";
import {expectedStripeLivemode} from "../../../lib/stripe-config";
import { checkoutOwner } from "../../../lib/checkout-owner";

export async function GET(request: Request) {
  const maintenance = await maintenanceResponse("orders");
  if (maintenance) return maintenance;
  const headers = { "Cache-Control": "no-store" };
  try {
    const id = new URL(request.url).searchParams.get("session_id");
    if (!id || !/^cs_[a-zA-Z0-9_]{8,250}$/.test(id)) return NextResponse.json({ error: "決済情報が正しくありません。" }, { status: 400 });
    if (id.startsWith(expectedStripeLivemode() ? "cs_test_" : "cs_live_")) return NextResponse.json({status:"expired"}, {headers});
    const { admin, stripe } = checkoutServices();
    const session = await stripe.checkout.sessions.retrieve(id);
    const { data: order, error } = await admin.from("pending_cell_orders").select("*").eq("id", session.metadata?.orderId || "").maybeSingle();
    if (error) throw new Error();
    if (!order || (order.reservation_version === 1 && checkoutOwner(request) !== order.owner_hash)) {
      return NextResponse.json({ status: "not_found" }, { headers });
    }
    const status = session.payment_status === "paid" ? (await settleCheckout(admin, stripe, order, session)).status : order.status;
    return NextResponse.json({ status }, { headers });
  } catch { return NextResponse.json({ error: "決済状況の確認を再試行してください。" }, { status: 503, headers }); }
}
