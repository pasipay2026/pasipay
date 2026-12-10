# PasiPay — Provider Approvals, Subaccount Routing & KYC Governance Specification

**Parent Entity:** PasiTechnologies Limited (Uganda)  
**Product:** PasiPay (Uganda Event-Ticketing MVP)  
**Document Purpose:** Persistent engineering & AI coding assistant (GitHub Copilot) reference capturing confirmed provider approvals, split-settlement routing rules, Africa's Talking SMS specifications, and KYC governance policies.  
**Last Updated:** December 2026  

---

## 1. Status of Provider Approvals & Confirmed Decisions

### 1.1 Flutterwave Uganda — Approved Status
* **Marketplace / Ticketing Approval:** **APPROVED / CONFIRMED.** PasiTechnologies Limited has received onboarding approval from Flutterwave (`Welcome to Flutterwave`), providing full API access to collections, split subaccounts, payouts, and compliance infrastructure without pending marketplace pre-approval blockers.
* **Subaccount Payout Routing (Bank vs. Mobile Money):** **CONFIRMED.** Flutterwave Uganda collection subaccounts support both Ugandan commercial bank accounts (requiring `account_bank` + `branch_code` in `meta`) and direct MTN/Airtel Uganda Mobile Money wallets (using the operator bank code and MSISDN).
* **Settlement Model:** **Scenario B — Non-Custodial Direct Split Settlement (`POST /v3/subaccounts` + `POST /v3/payments`).**
  * Buyer funds never settle into PasiTechnologies Limited’s bank account.
  * Flutterwave collects UGX payments, splits PasiPay’s agency commission from the Organizer’s net share, and settles directly to each party's verified destination on an automatic **T+1 business-day** schedule.
  * Subaccounts cannot hold funds indefinitely or use manual balance holds.

### 1.2 Africa’s Talking Uganda — Approval & SMS Configuration
* **Shortcode Architecture:** **Shared Shortcode with Keyword (`PASIPAY`)** for MVP (free setup, UGX 200,000/month, ~24-hour activation; UGX 65.00 per inbound SMS across MTN & Airtel Uganda). Dedicated UCC shortcode (~USD 4,000+ setup, ~2.5-month lead time) is deferred to Phase 2.
* **Outbound Sender ID:** Registered Alphanumeric Sender ID `PASIPAY` for one-way ticket receipts and alerts.
* **Connectivity Framing:** Always describe SMS ticketing and gate checking as *working without mobile data on the attendee's/usher's phone*—never describe it as "fully offline," as cellular network coverage and PasiPay's backend API must remain reachable.

### 1.3 Current Integration Mode — Sandbox Only
Provider onboarding and routing approvals do not authorize live processing. The current application must use sandbox payment and SMS flows only. Production credentials and live provider configuration remain disabled until compliance requirements and an explicit production launch checklist are approved.

---

## 2. Flutterwave Split-Payment & Fiscal Architecture

### 2.1 Fee-Bearer & Commission Rules
* **Standard Uganda Gateway Fees:** 3.0% on Mobile Money collections, 3.2% on local cards, 4.8% on international cards.
* **Fee-Bearer Configuration:** The Organizer selects the gateway-processing-fee bearer per event during event setup. PasiPay's platform commission is exactly **7% of ticket face value**. For this release's Uganda Mobile Money checkout, the modeled processing fee is **3% of ticket face value**. If buyer-borne, it is added to the buyer's total; if Organizer-borne, it is deducted from the Organizer's split. The processing fee is a separate pass-through allocation, never part of PasiPay's commission. Card processing is not enabled in this release.
* **URA Disclosed Commercial Agency Compliance:**
  * Checkout screens, digital receipts, and SMS confirmations must prominently display the **Organizer’s legal name** as the ticket seller and **PasiPay (a product of PasiTechnologies Limited)** as the disclosed collection agent.
  * PasiTechnologies Limited issues URA EFRIS tax invoices **strictly for its agency commission**, never for 100% gross ticket face value.
  * All financial records in `ledger_entries` are append-only, stored as integer `bigint` UGX amounts, and retained for at least **5 years** per the URA Tax Procedures Code Act (and **7 years** alongside KYC records).

### 2.2 Production Credentials & Webhook Verification
* **Environment Isolation:** Keep `FLWPUBK_TEST-...` and `FLWSECK_TEST-...` in local/staging environments until live launch checklist sign-off.
* **Server-Only Secrets:** Store `FLW_PUBLIC_KEY`, `FLW_SECRET_KEY`, and `FLW_WEBHOOK_HASH` (`verif-hash`) strictly in Vercel server environment variables. Never prefix secrets with `NEXT_PUBLIC_`.
* **Mandatory Webhook Double-Verification (`POST /api/v1/webhooks/flutterwave`):**
  1. Validate the incoming `verif-hash` header against `FLW_WEBHOOK_HASH`.
  2. Deduplicate using `provider_transaction_id` (`UNIQUE` constraint in `payment_transactions`).
  3. Re-query `GET /v3/transactions/:id/verify` directly from Flutterwave’s API to confirm `status === "successful"`, currency (`UGX`), and exact `amount` before issuing any ticket.
  4. Listen to `charge.dispute.create`, `charge.dispute.lost`, `refund.completed`, and `transfer.completed` to trigger dispute freezes, cross-event offsets, and Admin alerts.

---

## 3. Africa’s Talking Uganda SMS Specification

### 3.1 GSM-7 SMS Command Grammar (Under 160 Characters)
All outbound SMS templates must strictly use GSM-7 characters (no emojis or Unicode symbols, which reduce single-SMS limits from 160 to 70 characters).

1. **Buy Ticket (Inbound to Shared Shortcode):**
   * Syntax: `PASIPAY BUY <EVENT_CODE> <TIER> <QTY> <6_DIGIT_PIN>`
   * Example: `PASIPAY BUY KLAJAZZ VIP 2 482910`
2. **Lost Ticket Replacement (Inbound to Shared Shortcode):**
   * Syntax: `PASIPAY LOST <6_DIGIT_PIN>`
   * Behavior: Matches sender `phone_e164` and salted hash of the 6-digit security PIN; collects configured replacement fee via Flutterwave before invalidating the old ticket and issuing a new high-entropy code.
3. **Usher Gate Check (Inbound to Shared Shortcode):**
   * Syntax: `PASIPAY CHECK <TICKET_CODE> <6_DIGIT_PIN>`
   * Behavior: Resolves sender `phone_e164` to an active `usher_assignments` record. Atomically marks ticket `used` and replies with `VALID | <TICKET_TYPE> | PIN: MATCH` (or `PIN: NO MATCH`). **Never return the raw 6-digit PIN to the Usher.**

### 3.2 Callback Security & Delivery Reports
* **Inbound Endpoint:** `POST /api/v1/webhooks/africastalking/inbound-sms?token=<AT_WEBHOOK_SECRET>`
* **Delivery Report Endpoint:** `POST /api/v1/webhooks/africastalking/delivery?token=<AT_WEBHOOK_SECRET>`
* **Security & Idempotency Rules:**
  * Reject requests lacking a valid constant-time match on `token` (`401 Unauthorized`).
  * Deduplicate every inbound and DLR event using `provider_message_id` (`UNIQUE` in `sms_messages`).
  * Enforce rate limits (maximum **5 failed security-code attempts per 15 minutes** per phone number).
  * Sanitize inbound message bodies before logging so raw 6-digit PINs are never persisted in `sms_messages` or application logs.
  * On DLR `Failed` or `Rejected` for a paid ticket SMS, trigger an automated retry or Admin alert—never re-charge the attendee.
* **Server-Only Credentials:** `AT_USERNAME` (`pasitechnologies`), `AT_API_KEY`, `AT_SENDER_ID` (`PASIPAY`), `AT_SHORTCODE`, and `AT_WEBHOOK_SECRET`.

---

## 4. KYC Document Policy & Subaccount Onboarding

### 4.1 Statutory Document-Retention Period (Confirmed)
* **Verified Organizers:** Retain KYC documents, payout verification records, and audit logs for **7 years after account closure or final event settlement** (satisfying URA's 5-year Tax Procedures Code Act mandate and Uganda FIA/AML 5–7 year record-keeping rules).
* **Rejected / Abandoned Submissions:** Automatically purge uploaded files from storage **30 days** after rejection or abandonment, preserving only a non-PII audit log of the rejection reason.
* **PDPO Compliance:** Register **PasiTechnologies Limited** with Uganda’s Personal Data Protection Office (UGX 100,000/year) and disclose the 7-year statutory retention policy in the Organizer Merchant Agreement.

### 4.2 Private-Document Review Workflow
* **Storage Bucket (`kyc-documents`):** Private Supabase Storage bucket (`public = false`) with strict RLS.
* **Object Path:** `{organizer_id}/{submission_id}/{doc_type}_{uuid}.{ext}` (PDF, JPG, PNG only; max 5 MB; strip EXIF metadata).
* **Bucket RLS Rules:**
  * `INSERT`: Authenticated `organizer` into their own `{organizer_id}/` prefix when `kyc_status` is `unsubmitted` or `rejected`.
  * `SELECT`: Allowed **only** for the owning `organizer` and users with `role = 'chief_admin'`. Strictly denied to public users, Ushers, and read-only `admin` users.
  * `UPDATE / DELETE`: Denied to all client roles.
* **Time-Limited Review Access:** Server route `GET /api/v1/chief-admin/organizers/:id/kyc-files` issues **5-minute signed URLs** and writes an immutable `kyc_document_viewed` entry to `audit_logs`.

### 4.3 Chief Admin Verification Controls
Only `role = 'chief_admin'` may approve, reject, or suspend Organizer KYC via `PATCH /api/v1/chief-admin/organizers/:id/kyc`:
* **Individual Organizer Requirements:** Valid Ugandan National ID (NIN), Passport, or Driving Permit + URA TIN (if applicable) + proof of payout account ownership.
* **Registered Business Requirements:** URSB Certificate of Incorporation + Company URA TIN + National ID/Passport of at least one registered Director (+ board/signatory authorization if payout account name differs).
* **Audit Logging:** Every approval, rejection (with mandatory plain-language reason), or dispute suspension writes an immutable record to `audit_logs`.

### 4.4 Name-Matched Payout Validation & Subaccount Provisioning
Because T+1 split payouts cannot be clawed back once settled, payout destinations must match the verified Organizer before calling `POST /v3/subaccounts`:
1. **Account Resolution:** Call Flutterwave `POST /v3/accounts/resolve` with the submitted bank code + account number (or Mobile Money operator code + MSISDN) to fetch the official registered `account_name`.
2. **Name Matching:** Normalize strings (uppercase, remove titles/suffixes like `MR`, `MS`, `LTD`, `LIMITED`) and require **≥ 85% token match** against `organizer_payout_accounts.legal_name`. If below threshold, require documented beneficial-ownership proof (e.g., URSB Form 20) before Chief Admin override.
3. **Server-Side Subaccount Creation (`POST /v3/subaccounts`):**
   * Executed exclusively inside the Chief Admin approval handler (`decision: "approve"`), never directly from an Organizer form submission.
   * Include `country: "UG"`, `account_bank`, `account_number`, `business_name` (including disclosed-seller label), `split_type`, `split_value`, and `meta` (`branch_code` for bank accounts, `pasipay_organizer_id`).
   * Persist the returned `subaccount_id` (`RS_...`), masked account identifier (`payout_account_masked`), and `kyc_status = 'verified'`.

---

## 5. Copilot Implementation Guardrails (Summary)

1. **One Page at a Time:** Build only the explicitly requested route (next planned screen: `/organizer/events/new` using typed mock data). Do not scaffold unrequested routes, APIs, or tables.
2. **Design Tokens:** Main background `#FFFFFF`, cards/sections `#F7F7F5`, primary text `#171717`, secondary text `#5A5A5A`, primary CTA `#E87524` (hover `#C95712`), success text `#187A45`, success background `#EAF5EE`, borders `#E4E4E1`. Use Tailwind utility classes only (no inline `style={{...}}`) and Lucide React icons only.
3. **UI States:** Every data-driven screen/section must implement **Loading**, **Empty**, **Success**, and **Error** states.
4. **Security & Data Minimization:** Never expose secrets in client bundles; store 6-digit attendee security codes solely as salted hashes; enforce server-side role/ownership checks alongside Supabase RLS.
