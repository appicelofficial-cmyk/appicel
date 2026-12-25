import Stripe from 'stripe';
import {createHash} from 'node:crypto';
import {paymentAmount} from './money';
import {stripeClient,stripeSecretKey,assertStripeEnvironment,orderInStripeEnvironment} from './stripe-config';
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { validatePostLink, validatePostLinks } from "./post-links";
import { isLocale, translateUi } from "./i18n";

export type Admin = SupabaseClient;
export type Order = Record<string, any>;
export function checkoutServices() {
  const key = stripeSecretKey();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !url || !serviceKey) throw new Error("Checkout unavailable");
  return {
    stripe: stripeClient(),
    admin: createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }),
  };
}
export async function rpc(admin: Admin, name: string, args: Record<string, unknown> = {}) {
  const { data, error } = await admin.rpc(name, args);
  if (error || data == null) throw new Error("Database operation unavailable");
  return data;
}
export function cleanOrderLinks(payload: Order) {
  const p = { ...payload };
  const legacy = validatePostLink(p.link_url);
  p.link_url = legacy.ok ? legacy.url || null : null;
  if (!p.link_url) p.link_type = null;
  p.links = Array.isArray(p.links) ? p.links.flatMap((link: unknown, index: number) => {
    const checked = validatePostLinks([link]);
    return checked.ok ? checked.links.map(l => ({ ...l, sort_order: index })) : [];
  }) : [];
  p.images = Array.isArray(p.images) ? p.images : p.image_url ? [{
    image_url: p.image_url, original_image_url: p.original_image_url || p.image_url, sort_order: 0,
  }] : [];
  return p;
}
export function checkoutParams(order: Order): Stripe.Checkout.SessionCreateParams {
  const p = order.cell_payload;
  const money=paymentAmount(p);
  const locale = isLocale(p.display_locale) ? p.display_locale : "ja";
  // Hosted Checkout has no Arabic/Persian locale. Keep the order's language for
  // the product name, but send a supported locale so payment creation succeeds.
  const checkoutLocale = locale === "zh-Hans" ? "zh" : locale === "zh-Hant" ? "zh-TW" : locale === "ar" || locale === "fa" ? "en" : locale;
  return {
    mode: 'payment', locale: checkoutLocale,
    ...(process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION?{payment_method_configuration:process.env.STRIPE_PAYMENT_METHOD_CONFIGURATION}:{}),
    integration_identifier: 'appicel_hosted_usd_'+Array.from(createHash('sha256').update(String(order.id)).digest().subarray(0,8),n=>String.fromCharCode(97+n%26)).join(''),
    expires_at: Math.floor(Date.parse(order.checkout_expires_at) / 1000),
    client_reference_id: String(order.id), metadata: { orderId: String(order.id), planId: p.plan_id },
    line_items: [{ price_data: { currency: money.currency, unit_amount: money.amount,
      product_data: { name: `Appicel ${translateUi(locale,p.plan_label)}` } }, quantity: 1 }],
    success_url: `${order.checkout_origin}/?payment=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${order.checkout_origin}/?payment=cancel`,
    after_expiration: { recovery: { enabled: false } },
  };
}

// Unknown create outcome: discover the original session without creating another.
// The fixed creation window bounds this scan and prevents reusing a pruned key.
export async function findCheckoutSession(stripe: Stripe, order: Order) {
  if(!orderInStripeEnvironment(order))return null;
  if (order.stripe_session_id) return stripe.checkout.sessions.retrieve(order.stripe_session_id);
  if (!order.reservation_version) return null;
  const created = Math.floor(Date.parse(order.reservation_created_at) / 1000);
  for await (const session of stripe.checkout.sessions.list({
    created: { gte: created - 60, lte: created + 120 }, limit: 100,
  })) {
    if (session.metadata?.orderId === String(order.id) && session.client_reference_id === String(order.id)) return session;
  }
  return null;
}
export async function attachSession(admin: Admin, order: Order, session: Stripe.Checkout.Session) {
  assertStripeEnvironment(session);if(!orderInStripeEnvironment(order))throw Error("Order environment mismatch");
  if (session.client_reference_id !== String(order.id) || session.metadata?.orderId !== String(order.id) ||
      session.expires_at !== Math.floor(Date.parse(order.checkout_expires_at) / 1000)) throw new Error("Session mismatch");
  const attached = await rpc(admin, "attach_checkout_session", {
    p_order_id: String(order.id), p_session_id: session.id, p_expires_at: session.expires_at,
  });
  if (attached !== true) throw new Error("Session could not be attached");
}
export async function settleCheckout(admin: Admin, stripe: Stripe, order: Order, session: Stripe.Checkout.Session) {
  assertStripeEnvironment(session);if(!orderInStripeEnvironment(order))throw Error("Order environment mismatch");
  if (session.client_reference_id !== String(order.id) || session.metadata?.orderId !== String(order.id) ||
      (order.stripe_session_id && order.stripe_session_id !== session.id)) throw new Error("Session mismatch");
  if (session.payment_status !== "paid") return { status: "pending" };
  const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id;
  if (!paymentIntent) throw new Error("Payment identity unavailable");
  const result = await rpc(admin, "finish_checkout_cell", {
    p_order_id: String(order.id), p_session_id: session.id, p_payment_intent: paymentIntent,
    p_payload: cleanOrderLinks(order.cell_payload), p_amount: session.amount_total, p_currency: session.currency,
    p_session_expires_at: session.expires_at,
  });
  if (!result || !["paid", "cell_taken_refunded", "refund_required"].includes(result.status)) throw new Error("Unexpected payment result");
  if (result.status !== "refund_required") return result;
  try {
    const refund = await stripe.refunds.create({ payment_intent: paymentIntent, reason: "requested_by_customer",
      metadata: { orderId: String(order.id), reason: "cell_taken" } },
    { idempotencyKey: `appicel-cell-taken-refund-${order.id}` });
    await rpc(admin, "record_checkout_refund", {
      p_order_id: String(order.id), p_refund_id: refund.id, p_refund_status: refund.status,
    });
    return { status: "cell_taken_refunded" };
  } catch {
    await rpc(admin, "record_checkout_refund", {
      p_order_id: String(order.id), p_refund_id: null, p_refund_status: null,
    });
    throw new Error("Refund requires retry");
  }
}
