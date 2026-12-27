import { maintenanceResponse } from "../../../lib/maintenance";
import { NextResponse } from "next/server";
import { checkoutServices, rpc, settleCheckout } from "../../../lib/checkout";
import { settlementOutcome, webhookAudit } from "../../../lib/webhook-audit";

import {assertStripeEnvironment,stripeWebhookSecret} from '../../../lib/stripe-config';

export const runtime = "nodejs";
export async function POST(request: Request) {
  const maintenance = await maintenanceResponse("orders");
  if (maintenance) return maintenance;
  let auditedEventId: string | undefined;
  const audit = (outcome: string, status = 200) => { if (auditedEventId) webhookAudit(auditedEventId, outcome, status); };
  try {
    const { stripe, admin } = checkoutServices();
    const secret = stripeWebhookSecret();
    const signature = request.headers.get("stripe-signature");
    if (!secret) throw new Error();
    if (!signature) return NextResponse.json({ error: "署名を確認できません。" }, { status: 400 });
    let event;
    try { event = stripe.webhooks.constructEvent(await request.text(), signature, secret); }
    catch { return NextResponse.json({ error: "署名を確認できません。" }, { status: 400 }); }
    if (!["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired", "checkout.session.async_payment_failed"].includes(event.type)) {
      return NextResponse.json({ received: true });
    }
    assertStripeEnvironment(event);
    auditedEventId = event.id;
    // Re-read current Stripe state so out-of-order events cannot undo a payment.
    const session = await stripe.checkout.sessions.retrieve((event.data.object as { id: string }).id);
    const orderId = session.metadata?.orderId;
    if (!orderId) throw new Error();
    const { data: order, error } = await admin.from("pending_cell_orders").select("*").eq("id", orderId).single();
    if (error || !order || session.client_reference_id !== String(order.id)) throw new Error();
    if (order.status === "paid" || order.status === "cell_taken_refunded") {
      audit("already_processed");
      return NextResponse.json({ ok: true, alreadyProcessed: true });
    }
    if (session.payment_status === "paid") {
      const result = await settleCheckout(admin, stripe, order, session);
      audit(settlementOutcome(result));
      return NextResponse.json({ ok: true, ...result });
    }
    if (session.status === "expired") {
      await rpc(admin, "release_checkout_cell", { p_order_id: String(order.id), p_session_id: session.id });
      audit("release_requested");
    } else { audit("no_action"); }
    return NextResponse.json({ received: true });
  } catch {
    audit("retry_required", 503);
    return NextResponse.json({ error: "決済の反映を再試行します。" }, { status: 503 });
  }
}
