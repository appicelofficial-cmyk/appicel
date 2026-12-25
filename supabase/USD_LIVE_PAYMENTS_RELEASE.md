# USD pricing and Stripe live release

Prepared from production commit 7ef61ea7aa0c985f4e86cc5b74518f667bb25a14 on branch feature/usd-live.

## Prices

| New sale | Duration | USD | Stored cents |
|---|---:|---:|---:|
| Normal | 1 day | 1 | 100 |
| Normal | 7 days | 6 | 600 |
| Premium | 1 day | 3 | 300 |
| Premium | 7 days | 18 | 1800 |

New free and 30-day sales are retired. Existing listings/orders are preserved. Old JPY records keep their original yen amount; new USD records store cents and currency explicitly. The admin console searches USD/JPY, formats refunds in the payment currency and explains minimum-unit rounding. The site returns Checkout to the same hostname that began the order, preserving the owner cookie.

## Live credentials (never place values in this file, Git, chat or logs)

Production-only Vercel settings prepared without redeploying:

- STRIPE_MODE=live
- STRIPE_PAYMENT_METHOD_CONFIGURATION=pmc_1SD7323TKHdctoxh6cKaZQCF
- STRIPE_LIVE_WEBHOOK_SECRET: sensitive; stored directly from the live endpoint creation response.
- STRIPE_LIVE_SECRET_KEY: **not yet supplied**. The account owner creates a restricted live API key and saves it as a sensitive Production variable. The Stripe OAuth connection used by the assistant does not issue the app's server key.

Keep the existing STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET for preview/test and rollback; do not overwrite them. Live code refuses a missing or test-prefix live key and refuses test-mode events/orders in live fulfillment. Only a restricted key for acct_1SD72X3TKHdctoxh should be used.

The app calls Checkout Sessions create/list/retrieve/expire and Refunds create/list. Grant Checkout Sessions write, refund creation/write and charge/refund read as exposed in the Stripe key editor; do not grant unrelated Billing/Connect/Treasury access. Verify the actual restricted key's API permissions before reopening sales; if Stripe reports an insufficient resource permission, add only the permission named by that error. All previous automated and real sandbox session checks used the existing isolated test key, so they do not prove the future live key's permissions.

## Live notification endpoint prepared

- Account: acct_1SD72X3TKHdctoxh (appicel)
- Endpoint: we_1UqYp93TKHdctoxhncJpBRiD
- URL: https://www.appicel.com/api/stripe-webhook (no redirect)
- API version: 2026-09-30.endive (supported version in the connected endpoint API)
- Events: checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired.
- SDK: stripe 23.4.0, request API 2026-12-16.endive. Webhook handler verifies the raw-body signature and retrieves current session state; it does not depend on the embedded session schema.
- Endpoint creation and configuration do not constitute a successful live event delivery test.

## Release sequence — pending, not performed

1. Save the restricted live server key in Vercel Production. Verify its account and permissions without making a real payment.
2. Confirm GitHub main and current production still match the baseline. Review preflight_usd_payments.sql on production. Match both function signatures/definitions before applying SQL; if they differ, stop and review.
3. Set orders maintenance and redeploy the current production commit. Verify public admission is 503/maintenance and existing-order status still works. Confirm in-flight requests finished, or wait the documented maximum runtime plus DB timeout. Old test-mode open Checkout sessions must expire; do not replace their stored amounts or settle them with a live key.
4. Obtain and verify a fresh manual production backup using PRODUCTION_MANUAL_BACKUP.md (completion marker, dump/roles hashes and pg_restore listing). Do not assume an older backup covers the latest data. Storage media is outside the DB dump.
5. Apply migrations/202612250001_usd_payments.sql once. This is transactional, uses a five-second lock timeout, preserves rows and backs up the previous function definitions in an RLS-protected private table. Run inspect_usd_payments.sql: all boolean fields must be true. Record row counts before/after.
6. Commit/review and fast-forward only the intended release to GitHub main. Wait for Vercel Production Ready; verify its commit and both public domains. Keep orders maintenance during validation.
7. Verify the server key, 4 USD tariffs, signature rejection, real live notification delivery and payment/DB consistency. A live customer payment must not be claimed as tested unless actually authorized and completed. Live settings alone do not prove a successful paid publication.
8. Reopen normal admission only after the preceding checks. Read both domains again and record deployment ID/commit and mode.

## Rollback

Before any USD order exists, while orders maintenance is active, rollback_usd_payments_before_sales.sql restores the old function definitions and refuses to run if USD orders/listings/history exist. It keeps added currency columns and function backups for audit. After a USD order exists, preserve currency-aware fulfillment and fix forward while admission remains stopped; do not restore yen-only code or change existing orders' amounts.

## Validation evidence

- Automated API/DB/UI/security regression suite: see review-artifacts/usd-all-tests.txt (final result recorded at release review).
- Real Stripe sandbox: four Checkout sessions generated, retrieved with USD 100/600/300/1800 cents, then expired; no test or live payment completed. review-artifacts/usd-stripe-sandbox.json.
- Browser: desktop Japanese and mobile Japanese/English/Persian, four plan values and localized USD amounts, no page exceptions; API/DB writes intercepted. review-artifacts/usd-browser.json and screenshots.
- Production build: review-artifacts/usd-build.txt.
- New payment/configuration files lint: review-artifacts/usd-focused-lint.txt. Repository-wide lint has existing unrelated findings; do not report it as passing.

## Open launch decisions outside this implementation

No paid infrastructure subscription, R2 migration, Stripe Tax, automatic tax collection or Adaptive Pricing setting was enabled. Existing tax behavior is preserved. Seller/contact/legal placeholders still require the owner's actual details before real sales; this release does not invent them. Confirm tax treatment separately rather than assuming Stripe automatically calculates overseas tax.

References: https://docs.stripe.com/keys/restricted-api-keys ; https://docs.stripe.com/webhooks ; https://vercel.com/docs/environment-variables/managing-environment-variables
