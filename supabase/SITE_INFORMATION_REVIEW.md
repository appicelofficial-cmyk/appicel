# Site information update — local review

- Renamed /guide and its menu label to Appicelとは; kept the existing URL for existing links.
- Added /pricing: four current USD prices from PLANS, with shared image/link/text limits; premium-only MP4 and comment settings. Normal 1/7 days USD 1/6, premium 1/7 days USD 3/18. No payment logic changed.
- Updated terms/disclosures for the current paid 1/7-day plans, USD/FX, premium videos and payment options. Preserved the existing cancellation/refund policy and old-order terms. Inquiry instructions allow matching when the payment email is unknown.
- Added the operator-supplied name, address, telephone and email to businessInformation; related policy/contact pages use these values. Contact guidance requests email for inquiries, publication problems and refunds. No claim of phone availability or legal completeness was invented.
- Updated privacy scope for public video and existing publication monitoring/inquiry management.
- Menu, overview and pricing copy have 18-language translations. Legal document bodies retain the existing explicitly labelled Japanese presentation.

## Verification

- Production build and TypeScript passed (43 routes including /pricing).
- Focused ESLint for all changed TS/TSX files passed.
- Existing USD regression tests: 4/4 passed.
- 28 translation rows: all 18 columns and placeholders match.
- Browser: 18 languages for overview/menu/pricing plus mobile legal/terms/privacy/contact (22 checks), zero page exceptions, no horizontal overflow at 320/390/1440px where checked. API calls intercepted; no external business writes or payments.
- Evidence: review-artifacts/site-information/.
- Local preview http://localhost:3244. Not pushed or deployed by this task.

## Items still awaiting owner details/decisions

- Inquiry hours are omitted (not listed among the statutory mail-order advertising items). Effective date is 2026年12月27日 (the owner’s local date when requested).
- Privacy statements for overseas data handling and detailed retention remain unconfirmed/blank, as before. The generic draft notice was removed at the owner’s request; this does not fill or certify the remaining disclosure fields.
- Operator was informed that an email-first inquiry policy does not remove the requirement for a telephone number at which the operator can actually be reached. No commitment to a callback schedule was invented.

Official references reviewed:
- Consumer Affairs Agency mail-order advertising: https://www.no-trouble.caa.go.jp/what/mailorder/advertising.php
- Consumer Affairs Agency Q&A: https://www.no-trouble.caa.go.jp/qa/advertising.html
- Personal Information Protection Commission disclosure guidance: https://www.ppc.go.jp/all_fad_index/fad2-5-1-q3/

Follow-up copy review: omitted inquiry-hour rows from disclosures/contact, removed the legacy-JPY one-yen example from public refund copy, and added the registration-free browsing/posting statement in all 18 languages. Payment/refund calculations are unchanged. Source for required advertising items: https://www.no-trouble.caa.go.jp/what/mailorder/index.html
