import Stripe from 'stripe';

// Production keys are separate from the existing preview/sandbox credentials.
export function stripeSecretKey() {
  return process.env.STRIPE_MODE === 'live'
    ? process.env.STRIPE_LIVE_SECRET_KEY
    : process.env.STRIPE_SECRET_KEY;
}
export function stripeWebhookSecret() {
  return process.env.STRIPE_MODE === 'live'
    ? process.env.STRIPE_LIVE_WEBHOOK_SECRET
    : process.env.STRIPE_WEBHOOK_SECRET;
}
export function expectedStripeLivemode() {
  const key = stripeSecretKey() || '';
  const live = /^(sk|rk)_live_/.test(key), test = /^(sk|rk)_test_/.test(key);
  if (!live && !test && process.env.APPICEL_ISOLATED_SANDBOX !== '1') throw Error('Stripe configuration unavailable');
  if (test && process.env.NEXT_PUBLIC_SUPABASE_URL?.toLowerCase().includes('vrtykwkzihmrqfgucewr')) throw Error('Test payments cannot use the production database');
  if (process.env.STRIPE_MODE && process.env.STRIPE_MODE !== (live ? 'live' : 'test')) throw Error('Stripe environment mismatch');
  return live;
}
export function stripeClient() {
  const key = stripeSecretKey();
  if (!key) throw Error('Stripe unavailable');
  expectedStripeLivemode();
  return new Stripe(key, {timeout:10000, maxNetworkRetries:0, apiVersion:'2026-12-16.endive'});
}
export function assertStripeEnvironment(object:{livemode:boolean}) {
  if (object.livemode !== expectedStripeLivemode()) throw Error('Stripe environment mismatch');
}
export function orderInStripeEnvironment(order:{cell_payload?:{payment_livemode?:boolean};stripe_session_id?:string}) {
  return (order.cell_payload?.payment_livemode ?? String(order.stripe_session_id || '').startsWith('cs_live_')) === expectedStripeLivemode();
}
