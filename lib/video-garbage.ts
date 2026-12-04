import { Admin, attachSession, findCheckoutSession, rpc, settleCheckout } from "./checkout";
import Stripe from "stripe";
import { VIDEO_BUCKET } from "./video-policy";
import { videoThumbnailPath } from "./video-thumbnail";

export async function collectVideoGarbage(admin: Admin, stripe: Stripe) {
  // A timed-out DB hold is NOT proof of an unpaid Stripe order. Reconcile first.
  const orders = await admin.from("pending_cell_orders").select("*").eq("status", "pending")
    .lt("checkout_expires_at", new Date().toISOString()).not("cell_payload->>video_id", "is", null)
    .order("checkout_expires_at", { ascending: true }).limit(50);
  if (orders.error) throw new Error("Order reconciliation unavailable");
  let deferred = 0;
  for (const order of orders.data || []) {
    if (!order.cell_payload?.video_id) continue;
    try {
      const session = await findCheckoutSession(stripe, order);
      if (!session) {
        // Only after a complete successful Stripe search and a full-day margin.
        if (Date.parse(order.checkout_expires_at) < Date.now() - 86400000) await rpc(admin, "release_checkout_cell", { p_order_id: String(order.id), p_session_id: null });
        else deferred++;
        continue;
      }
      if (session.client_reference_id !== String(order.id) || session.metadata?.orderId !== String(order.id)) throw new Error();
      if (!order.stripe_session_id) await attachSession(admin, order, session);
      if (session.payment_status === "paid") await settleCheckout(admin, stripe, order, session);
      else if (session.status === "expired") await rpc(admin, "release_checkout_cell", { p_order_id: String(order.id), p_session_id: session.id });
    } catch { deferred++; }
  }
  const candidates: { id: string; path: string }[] = await rpc(admin, "claim_video_garbage");
  let removed = 0;
  for (const asset of candidates) {
    const { error } = await admin.storage.from(VIDEO_BUCKET).remove([asset.path, videoThumbnailPath(asset.path)]);
    if (error) { deferred++; continue; }
    await rpc(admin, "ack_video_garbage", { p_id: asset.id }); removed++;
  }
  return { removed, deferred };
}
