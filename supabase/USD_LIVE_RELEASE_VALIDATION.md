# USD release validation

Local candidate based on production 7ef61ea7aa0c985f4e86cc5b74518f667bb25a14.

- Regression tests: 268 passed / 268, zero failed/skipped. Includes all four USD tariffs, legacy JPY preservation, amount/currency forgery rejection, mode separation, signature failure handling, duplicate webhook idempotency, refund-required paths, private MP4 publication, postflight and guarded rollback, plus existing admin/MFA/security and UI tests.
- Windows tests used the Windows system PowerShell module path; the inherited module path previously prevented Get-Acl from loading. No application fix or test skipping was used to bypass those tests.
- Next.js 16.4.6 production build and TypeScript: passed.
- Focused ESLint on the new money/plan/Stripe configuration and changed payment API files and support procedure: passed. Repository-wide ESLint is not green; its existing broad findings remain outside this release.
- Real existing Stripe sandbox: Checkout Sessions created and retrieved for USD cents 100, 600, 300 and 1800, all livemode=false, then expired. No payment completed, charged or refunded. This verifies Stripe's acceptance of the request format and prices, not end-to-end paid publication.
- Browser: desktop 1440px Japanese; mobile 390px Japanese, English and Persian. Four choices and localized USD values matched; zero page exceptions. Supabase/business routes were intercepted: no live or test DB writes from the browser checks.
- Database behavior tested on isolated PGlite schema with reservation, editing, MP4/thumbnail and support migrations. Production SQL has not been applied.
- Live webhook endpoint and Production variables prepared; at initial validation the live server API key was missing. The owner subsequently saved it, and Production-only secret storage was confirmed on 2026-12-25 JST without reading its value; runtime acceptance remains unverified. No push, production deployment, live customer payment or reception-mode change was performed.

Machine-readable evidence and screenshots remain locally under review-artifacts/usd-*; no credentials are stored there. Follow USD_LIVE_PAYMENTS_RELEASE.md for remaining live cutover steps.

- Final guard regression: test Stripe keys targeting vrtykwkzihmrqfgucewr fail before posting-attempt or reservation writes. The isolated axvkqoehexqjfwapnfwt test database remains allowed. Full 268-test suite and production build passed after this change.
