import { maintenanceResponse } from "../../../lib/maintenance";
import { NextResponse } from "next/server";
import { checkoutOwner, sameOrigin } from "../../../lib/checkout-owner";
import { attachSession, checkoutParams, checkoutServices, findCheckoutSession, rpc, settleCheckout } from "../../../lib/checkout";

import {orderInStripeEnvironment} from '../../../lib/stripe-config';

async function handle(request: Request, action: "cancel" | "resume" | null) {
  const headers = { "Cache-Control": "no-store" };
  try {
    if (action && !sameOrigin(request)) return NextResponse.json({ error: "送信元を確認できません。" }, { status: 403 });
    const owner = checkoutOwner(request);
    if (!owner) return NextResponse.json({ status: "none" }, { headers });
    const { admin, stripe } = checkoutServices();
    const { data: orders, error } = await admin.from("pending_cell_orders").select("*")
      .eq("owner_hash", owner).eq("reservation_version", 1).order("reservation_created_at", { ascending: false }).limit(1);
    if (error) throw new Error();
    const order = orders?.[0];
    if (!order) return NextResponse.json({ status: "none" }, { headers });
    if (["paid", "cell_taken_refunded"].includes(order.status)) return NextResponse.json({ status: order.status }, { headers });
    if (order.status === "cancelled") return NextResponse.json({ status: "expired" }, { headers });
    if(!orderInStripeEnvironment(order))return NextResponse.json({status:'expired'},{headers});
    let session = await findCheckoutSession(stripe, order);
    if (!session && action === "resume" && order.status === "pending" &&
        Date.now() / 1000 <= Date.parse(order.checkout_expires_at) / 1000 - 1805) {
      session = await stripe.checkout.sessions.create(checkoutParams(order), { idempotencyKey: `appicel-checkout-${order.id}` });
    }
    if (!session) return NextResponse.json({ status: Date.parse(order.hold_until) > Date.now() ? "recovering" : "expired",
      expires_at: order.hold_until }, { headers });
    await attachSession(admin, order, session);
    if (session.payment_status === "paid") return NextResponse.json(await settleCheckout(admin, stripe, order, session), { headers });
    if (action === "cancel" && session.status === "open") {
      try { await stripe.checkout.sessions.expire(session.id); } catch { /* Re-read after a payment race. */ }
      session = await stripe.checkout.sessions.retrieve(session.id);
      if (session.payment_status === "paid") return NextResponse.json(await settleCheckout(admin, stripe, order, session), { headers });
    }
    if (session.status === "expired") {
      await rpc(admin, "release_checkout_cell", { p_order_id: String(order.id), p_session_id: session.id });
      return NextResponse.json({ status: "expired" }, { headers });
    }
    return NextResponse.json({ status: session.status === "open" ? "open" : "processing",
      url: session.status === "open" ? session.url : null, x: order.cell_payload.x, y: order.cell_payload.y,
      expires_at: order.hold_until }, { headers });
  } catch {
    return NextResponse.json({ error: "決済状況を確認できません。時間をおいて再確認してください。" }, { status: 503, headers });
  }
}
export async function GET(request: Request) {
  const maintenance = await maintenanceResponse("orders");
  if (maintenance) return maintenance; return handle(request, null); }
export async function POST(request: Request) {
  const maintenance = await maintenanceResponse("orders");
  if (maintenance) return maintenance;
  try {
    const { action } = await request.json();
    if (action !== "cancel" && action !== "resume") return NextResponse.json({ error: "操作が正しくありません。" }, { status: 400 });
    return handle(request, action);
  } catch { return NextResponse.json({ error: "操作が正しくありません。" }, { status: 400 }); }
}
