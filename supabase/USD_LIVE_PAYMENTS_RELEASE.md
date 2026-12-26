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
- STRIPE_LIVE_SECRET_KEY: **saved by the owner; metadata confirmed 2026-12-25 JST**. Vercel reports type sensitive and target Production only (variable ID WYDMPVgKacuE2APU). The value was not read, copied or logged; key-prefix/account/permission acceptance by the running app is still unverified. The Stripe OAuth connection used by the assistant is separate from the app server credential.

Keep the existing STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET for preview/test and rollback; do not overwrite them. Live code refuses a missing or test-prefix live key and refuses test-mode events/orders in live fulfillment. Only a restricted key for acct_1SD72X3TKHdctoxh should be used.

The app calls Checkout Sessions create/list/retrieve/expire and Refunds create/list. The owner’s final key review screen showed exactly two write permissions: Checkout Sessions and Charges and Refunds. These cover Checkout creation/inspection/expiration, automatic conflict refunds and refund history; do not grant unrelated Billing/Connect/Treasury access. Verify the actual restricted key's API permissions before reopening sales; if Stripe reports an insufficient resource permission, add only the permission named by that error. All previous automated and real sandbox session checks used the existing isolated test key, so they do not prove the future live key's permissions.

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
4. Obtain and verify a fresh manual production backup using the existing local procedure at C:/Users/81709/OneDrive/Desktop/appicel/supabase/PRODUCTION_MANUAL_BACKUP.md (completion marker, dump/roles hashes and pg_restore listing). Do not assume an older backup covers the latest data. Storage media is outside the DB dump.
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

## 2026-12-25 JST — key saved, cutover pending

- Confirmed Production-only secret storage through Vercel metadata, without decrypting or revealing the key.
- GitHub main remains 7ef61ea7aa0c985f4e86cc5b74518f667bb25a14. Production remains READY on dpl_6x65QBMqxwrWE4Bg9mR7LDuw75Nz. No release deployment was triggered.
- Production Supabase SQL Editor is signed out. The existing browser tab returns to project vrtykwkzihmrqfgucewr/sql/new after owner sign-in; the other Supabase tab targets the test project and must not be confused with production. No credentials or password-manager content were inspected.
- Four PostgreSQL clients start as 17.11; the existing production CA file is present. No DB connection was made by the preparation check.
- Latest completed local backup marker is 2026-12-12T17:15:54.514Z. This is not a fresh pre-cutover backup; a new validated backup remains necessary after admission is stopped and prior requests have drained.
- Next dependency: owner signs into Supabase. Then run read-only preflight before maintenance, backup, migration and deployment. No SQL, admission-mode change or live payment was performed in this check.

## 2026-12-25 JST — preflight passed; admission stopped; fresh backup pending

- Owner signed into the production dashboard. Read-only preflight ran successfully on vrtykwkzihmrqfgucewr: postgres 17.6; existing cells 2; active pending orders 0; legacy fulfillment and support-target function text checks both true; USD migration not yet applied. Query ID: 2a678226-08ef-4786-a11c-b525528576a9.
- Set Production APPICEL_MAINTENANCE_MODE to orders and redeployed the exact existing commit 7ef61ea7aa0c985f4e86cc5b74518f667bb25a14, withLatestCommit=false. Deployment dpl_9bQ13CxYZwpZyw3R9kYdK73S7Y4b became READY and owns www.appicel.com, appicel.vercel.app and the apex alias. No new pricing code was pushed or deployed.
- Both public domains verified 2026-12-25T14:53:36.264Z: ownerless/no-Origin/no-body POST /api/checkout-owner returned 503/maintenance and no Set-Cookie; ownerless GET /api/checkout-status returned 200/none.
- Current project resourceConfig has Fluid Compute enabled and functionDefaultTimeout=300 seconds. Source has no longer posting/upload/checkout override; the only explicit overrides are 60-second support routes. Conservative backup start is 2026-12-25T14:59:46.264Z (300-second function duration plus 60-second SQL buffer plus 10-second Stripe-call buffer after public verification). This uses a bounded wait and does not directly observe completion of every external request.
- Operator launcher: C:/Users/81709/OneDrive/ドキュメント/ChatGPT/Appicel/run-usd-production-backup.cjs. It checks both public admission/status responses, waits until the recorded time, checks again, and asks for the existing DB password through PowerShell Read-Host -AsSecureString. The password goes only through the existing anonymous stdin delivery; it is not passed in arguments, chat, files or logs. OS module path is set only for the child process. Dummy --self-test passed without DB access or backup creation.
- **Pending:** owner runs the launcher and enters the DB password privately; validate the new completion marker, listing and hashes, then apply USD migration. No fresh backup, migration, USD release or live payment has yet been performed. orders remains active.

## 2026-12-26 JST — backup validated and USD migration applied

- Fresh pre-migration backup completed 2026-12-25T15:02:47.414Z (2026-12-26 00:02:47 JST), folder 2026-12-25T15-02-10-179Z-ebcd6254. Production ref/host/database matched; dump and roles SHA-256 matched; regenerated pg_restore --list matched all 983 nonempty lines; private error log was empty. Started after the recorded admission-drain deadline. Restore execution is untested and Storage object bytes are excluded.
- During manual transfer into the SQL editor, two permission statements were mistakenly entered with a six-argument save_free_cell signature. The source migration file already had the correct five-argument signature. That attempt stopped; a separate rollback check showed backup table, validator and currency column absent, the original five-argument function present, six-argument function absent and cells still 2. Corrected only those two UI permission statements and reran successfully (Success. No rows returned).
- A usage-limit interruption happened after the read-only postflight was submitted. On resume the browser session was restored; the unsaved snippet was gone, so the read-only postflight was rerun, not the migration. All 11 checks passed: validator, wrapper backup, four function backups, all four exact USD tariffs, free retirement, browser RPC denial, service RPC allowance, backup RLS. Cells=2, both legacy JPY amounts preserved, USD cells=0, active pending orders=0. Verification timestamp 2026-12-26T14:54:50.829Z.
- Current production remains orders maintenance on dpl_9bQ13CxYZwpZyw3R9kYdK73S7Y4b, commit 7ef61ea7. Both public domains still return 503/maintenance for ownerless no-body admission POST and 200/none for ownerless status GET. GitHub main still matches the baseline.
- Next: fast-forward the reviewed USD candidate to main, verify Production Ready and prices while admission remains stopped, then reopen and perform a single unpaid live Checkout creation/cancellation check without completing a payment. Validate the resulting Stripe session currency, amount, live flag and cancellation. No customer charge is authorized or performed by this check.

- Additional launch guard: a test-prefix Stripe key is refused when NEXT_PUBLIC_SUPABASE_URL targets the known production project, including Preview/local misconfiguration. Checkout configuration is checked before consuming a posting-attempt RPC or reserving a cell. This prevents test payments from publishing into the production database while keeping the isolated appicel-test workflow usable.
