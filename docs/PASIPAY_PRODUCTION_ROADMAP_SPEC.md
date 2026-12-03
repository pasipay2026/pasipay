# PasiPay — Production Readiness & End-to-End Implementation Specification

**Parent Entity:** PasiTechnologies Limited (Uganda)  
**Product:** PasiPay (Uganda Event-Ticketing MVP)  
**Document Purpose:** Complete architectural, database, API, security, and compliance resolution for all unimplemented production workflows and prototype-only areas, structured for GitHub Copilot and engineering execution.  
**Last Updated:** December 2026  

---

## 0. Execution & Copilot Guardrails

* **Incremental Delivery Rule:** Build cohesive vertical slices, keeping unrelated routes and products out of scope. For the approved production-readiness effort, interdependent API, database, and UI work may span multiple surfaces; do not weaken existing test assertions or mix SomaBridge/other verticals into PasiPay.
* **Design System:** Main background `#FFFFFF`, sections/cards `#F7F7F5`, primary text `#171717`, secondary text `#5A5A5A`, primary action `#E87524` (hover `#C95712`), success text `#187A45`, success background `#EAF5EE`, borders `#E4E4E1`. Tailwind utility classes only (no inline `style={{...}}`); Lucide React icons only.
* **UI States:** Every screen/section must handle **Loading**, **Empty**, **Success**, and **Error** states without leaking raw stack traces or secrets.

---

## 1. Payment, 15-Minute Inventory Reservation & Ticket Purchasing

### 1.1 Database Schema Extensions (`orders` & `order_items`)
Add explicit reservation expiry and pricing breakdown columns to prevent overselling during unpaid checkouts:
* `orders.expires_at timestamptz not null` (set to `now() + interval '15 minutes'` on order creation).
* `orders.fee_bearer text not null` snapshots the Organizer's event-level gateway-fee choice (`buyer` or `organizer`).
* `orders.disclosed_seller_name text not null` (snapshotted from `organizer_payout_accounts.legal_name` at checkout time for URA disclosed-agency auditability).

### 1.1.1 Fee allocation
The Organizer chooses who bears the gateway-processing fee while setting up the event. For ticket face value `F` UGX, PasiPay commission is `round(F × 7%)` and this release's Uganda Mobile Money processing fee is `round(F × 3%)`, each rounded to the nearest whole UGX. Buyer-borne processing is added to the buyer's total (`F + processing fee`); Organizer-borne processing reduces the Organizer's allocation (`F − commission − processing fee`). The processing fee is a separate pass-through allocation, not platform commission. Card checkout is not enabled in this release.

### 1.2 Atomic 15-Minute Reservation RPC (`create_reserved_order`)
* **Endpoint:** `POST /api/v1/public/orders`
* **Transactional Logic (PostgreSQL RPC):**
  1. Lock target `ticket_types` rows (`FOR UPDATE`) and confirm `events.status = 'active'` and `organizer_payout_accounts.kyc_status = 'verified'`.
  2. Calculate active committed inventory per tier:
     $$	ext{Committed} = 	ext{Issued Tickets } (	ext{status} \in \{	ext{'active'}, 	ext{'used'}, 	ext{'replaced'}\}) + 	ext{Pending Order Items } (	ext{orders.status} = 	ext{'pending'} \land 	ext{orders.expires\_at} > 	ext{now()})$$
  3. Reject with `409 Conflict` (`INSUFFICIENT_CAPACITY`) if $	ext{Committed} + 	ext{Requested Qty} > 	ext{capacity}$.
  4. Hash the attendee's 6-digit numeric security code server-side using **Argon2id** (or PBKDF2-SHA256 with per-order salt); never persist or log the plaintext PIN.
  5. Insert `orders` (`status = 'pending'`, `expires_at = now() + 15m`, unique `idempotency_key`) and `order_items`.
* **Scheduled Expiry Cleanup:** Run a Supabase `pg_cron` job (or Vercel Cron every 2 minutes) updating `orders SET status = 'expired' WHERE status = 'pending' AND expires_at <= now()`, freeing held capacity automatically.

### 1.3 Flutterwave Split-Payment Initialization (`POST /api/v1/public/orders/:id/payment`)
* Verify order is `pending` and `expires_at > now()`.
* Call Flutterwave `POST /v3/payments` with:
  * `tx_ref`: unique idempotent order payment reference (`PP-ORD-{order_short_id}-{attempt}`).
  * `amount`: exact `total_paid_ugx` (integer UGX).
  * `currency`: `"UGX"`.
  * `subaccounts`: `[{ "id": organizer_subaccount_id, "transaction_charge_type": "flat", "transaction_charge": platform_fee_ugx + provider_fee_ugx }]` (ensuring PasiPay’s exact commission and gateway fee are separated from the Organizer's T+1 direct settlement).
  * `meta`: `{ "order_id": order.id, "disclosed_seller": order.disclosed_seller_name }`.
* Persist `payment_transactions` row (`status = 'initiated'`).

### 1.4 Authenticated Webhook & Double-Verification (`POST /api/v1/webhooks/flutterwave`)
1. **Signature Check:** Verify `verif-hash` header against `FLW_WEBHOOK_HASH` using constant-time comparison (`401` on mismatch).
2. **Event Routing (`event === "charge.completed"`):**
   * Re-query `GET /v3/transactions/:id/verify` from Flutterwave’s server API.
   * Verify `data.status === "successful"`, `data.currency === "UGX"`, `data.amount >= order.total_paid_ugx`, and `data.tx_ref` matches `payment_transactions.provider_reference`.
   * **Late Payment After Reservation Expiry:** If `order.status === 'expired'`, re-check available capacity atomically. If capacity still exists, fulfill normally; if sold out, flag order for automated refund and Admin alert.
3. **Atomic Fulfillment RPC (`fulfill_paid_order`):**
   * Idempotency guard: if `payment_transactions.status === 'succeeded'`, return `200 OK` immediately.
   * Update `payment_transactions` (`status = 'succeeded'`, `settlement_status = 'pending_t1'`, `confirmed_at = now()`) and `orders` (`status = 'paid'`, `paid_at = now()`).
   * Generate $N$ cryptographically random, high-entropy ticket codes (e.g., `PP-` + 10 uppercase Crockford Base32 characters = 50 bits entropy, collision-checked via `UNIQUE` constraint).
   * Insert append-only `ledger_entries` (see Section 3.2).
   * Enqueue outbound confirmation SMS via Africa’s Talking adapter (including disclosed Organizer legal name, event details, and ticket codes).

---

## 2. Lost-Ticket Replacement & Phone Verification

### 2.1 Eligibility & Fee Configuration
* **Configuration (`platform_settings` or env-backed config):** `replacement_fee_ugx` (e.g., `UGX 2,000` flat fee covering SMS + processing overhead, routed 100% to PasiTechnologies Limited).
* **Eligibility Rules:**
  * Ticket `status === 'active'` (cannot replace `used`, `refunded`, `cancelled`, or already `replaced` tickets).
  * Event `status === 'active'` and `events.ends_at` (or `starts_at + 12h`) has not passed.
  * Maximum **2 replacements** per original ticket chain.
  * Rate limit: Maximum **5 failed security-code attempts per 15 minutes** per `phone_e164` before temporary lockout.

### 2.2 Replacement Workflow (`POST /api/v1/public/ticket-replacements` & SMS `PASIPAY LOST`)
1. **Identity & Ownership Verification:**
   * Match requester `phone_e164` against `tickets.holder_phone_e164` (and `orders.buyer_phone_e164`).
   * Verify the 6-digit security PIN against `orders.security_code_hash` (incrementing `failed_pin_attempts` on mismatch).
   * *Forgot PIN Recovery:* If attendee lost their PIN, trigger an OTP via Africa’s Talking to `holder_phone_e164` (`POST /api/v1/public/orders/recover-pin`), verify OTP, and allow setting a new hashed PIN before continuing.
2. **Idempotent Fee Collection:**
   * Check for an existing `ticket_replacements` row where `old_ticket_id = target_ticket.id` and `status IN ('requested', 'fee_pending', 'completed')` to block duplicate SMS/web requests.
   * Initialize a standard Flutterwave payment (no organizer subaccount split; 100% platform service fee) for `replacement_fee_ugx`.
3. **Atomic Swap (`complete_ticket_replacement` RPC on `charge.completed`):**
   * Lock `tickets` row `FOR UPDATE`; re-verify `status === 'active'`.
   * Generate a new high-entropy `ticket_code` (`status = 'active'`).
   * Update old ticket: `status = 'replaced'`, `replaced_by_ticket_id = new_ticket.id`.
   * Update `ticket_replacements` (`status = 'completed'`, `new_ticket_id`, `completed_at = now()`).
   * Write `ledger_entries` (`replacement_fee_credit` to `platform`).
   * Dispatch SMS with the new ticket code and notice that the prior code is void.

---

## 3. Refunds, Disputes, T+1 Settlement Reconciliation & Ledger Engine

### 3.1 Webhook Handlers (`POST /api/v1/webhooks/flutterwave`)
* **`charge.dispute.create`:**
  * Mark `orders.status = 'disputed'` and `payment_transactions.settlement_status = 'held_dispute'`.
  * **Automated Freeze Rule:** Insert a `system_notifications` incident (`severity = 'critical'`, `category = 'payment_dispute'`) notifying Admins & Chief Admin. If an Organizer accumulates **≥ 2 open disputes** or a disputed amount exceeding **UGX 500,000**, automatically set `organizer_payout_accounts.kyc_status = 'suspended'` and pause active event checkouts pending Chief Admin review.
* **`charge.dispute.lost`:**
  * Invalidate any still-`active` tickets on the disputed order (`status = 'cancelled'`).
  * Record signed negative `ledger_entries` (`dispute_debit` against Organizer; `offset_adjustment` if funds were already settled T+1, creating a recoverable balance under the Organizer Merchant Agreement indemnity clause).
* **`refund.completed`:**
  * Transition `orders.status` to `'refunded'` (or `'partially_refunded'`), cancel affected `active` tickets (`status = 'cancelled'`), and write `refund_debit` ledger entries.
* **`transfer.completed` / Daily Settlement Reconciliation:**
  * Match Flutterwave subaccount settlement batches (`GET /v3/settlements`) against `payment_transactions` where `settlement_status = 'pending_t1'`.
  * Update `settlement_status = 'settled_split'` and record `settled_at` so Organizer `/revenue` and `/transactions` views reflect true bank/MoMo settlement status.

### 3.2 Double-Entry Style Append-Only Ledger (`ledger_entries`)
Every paid order writes balanced integer UGX entries in the same transaction as ticket issuance:
1. `owner_type: 'organizer'`, `entry_type: 'sale_split_credit'`, `amount_ugx: +organizer_share_ugx`
2. `owner_type: 'platform'`, `entry_type: 'agency_commission'`, `amount_ugx: +platform_fee_ugx`
3. `owner_type: 'platform'`, `entry_type: 'provider_fee_recovery'`, `amount_ugx: +provider_fee_ugx` (if buyer-borne)

---

## 4. Usher Operations & Security-Code Disclosure UX

### 4.1 Web Ticket-Check Workflow (`/usher` & `POST /api/v1/usher/check-ins`)
* **UI Activation:** Remove the prototype disabled banner on `/usher`; render a focused, high-contrast mobile-first check-in form accepting:
  * **Event Selector** (filtered to the Usher’s active `usher_assignments`).
  * **Ticket Code Input** (auto-uppercased, trimmed).
  * **Optional 6-Digit Attendee PIN Input** (when event/tier requires PIN confirmation).
* **Atomic Check-In RPC (`perform_ticket_checkin`):**
  1. Verify caller has `role = 'usher'` and an `active` assignment for `event_id`.
  2. Lock `tickets` row (`SELECT ... FOR UPDATE`).
  3. If not found or wrong event: log `check_ins` (`result = 'not_found'`), return neutral error.
  4. If `tickets.status !== 'active'`: log `check_ins` (`result = 'already_used'`), return exact `used_at` timestamp and ticket tier.
  5. If valid: atomically update `tickets SET status = 'used', used_at = now()`, insert `check_ins` (`result = 'valid'`, `channel = 'web'`), and return `{ result: 'valid', ticket_code, ticket_type, pin_verified: boolean }`.
* **Security Rule:** The API and UI **never** display the attendee’s raw 6-digit security code to the Usher—only `PIN: MATCH`, `PIN: NO MATCH`, or `PIN: NOT PROVIDED`.

---

## 5. Africa’s Talking SMS Service Adapter (`services/sms/`)

### 5.1 Provider Interface (`SmsProvider`)
Create a clean TypeScript interface in `services/sms/types.ts` with two implementations:
* `SandboxSmsProvider` (logs sanitized payloads to `sms_messages` in local/dev).
* `AfricasTalkingSmsProvider` (calls `https://api.africastalking.com/version1/messaging` using `AT_USERNAME`, `AT_API_KEY`, and `AT_SENDER_ID = 'PASIPAY'`).

### 5.2 Inbound Command Router (`POST /api/v1/webhooks/africastalking/inbound-sms`)
Validate `?token=<AT_WEBHOOK_SECRET>`, deduplicate by `provider_message_id`, enforce rate limits, and dispatch normalized uppercase GSM-7 commands:
* `PASIPAY BUY <EVENT_KEYWORD> <TIER_CODE> <QTY> <6_DIGIT_PIN>` → Creates 15-minute reservation + triggers Flutterwave Mobile Money push/payment instructions via SMS.
* `PASIPAY LOST <6_DIGIT_PIN>` → Runs lost-ticket verification + replacement fee prompt.
* `PASIPAY CHECK <TICKET_CODE> [6_DIGIT_PIN]` → Authenticates sender `phone_e164` against `usher_assignments`, invokes `perform_ticket_checkin(..., channel = 'sms')`, and replies within 160 GSM-7 chars.

---

## 6. Organizer KYC & Flutterwave Subaccount Onboarding (`/organizer/payout-settings`)

* **Enable Interactive Form:** Replace read-only placeholder controls on `/organizer/payout-settings` with a multi-step onboarding flow:
  1. **Legal Entity & URA Details:** Individual vs. Registered Business, Legal Name (disclosed seller), NIN / Registration Number, and URA TIN.
  2. **Private Document Upload:** Authenticated multipart upload through the server to private Supabase Storage bucket `kyc-documents` (`public = false`); validate MIME/signatures, strip image EXIF metadata, enforce 5 MB per file, and disclose the **7-year retention period after final settlement** (30-day purge on rejection).
  3. **Payout Destination & Name-Match Check:** Select Ugandan commercial bank (+ branch code) or verified MTN/Airtel Mobile Money number; run `POST /v3/accounts/resolve` server-side to confirm ≥ 85% token name match.
  4. **Chief Admin Approval & Subaccount Provisioning (`/chief-admin/kyc-approvals`):** Chief Admin inspects 5-minute signed document URLs, logs `audit_logs`, and executes `PATCH /api/v1/chief-admin/organizers/:id/kyc`, which calls Flutterwave `POST /v3/subaccounts` and saves `RS_...` to unlock event activation.

---

## 7. Replacing Prototype Fixtures & Compliance Controls

### 7.1 Prototype-to-Production Migration Checklist
| Surface | Current Prototype State | Target Live Data Source |
|---|---|---|
| `/events` & `/events/[eventId]` | Fixture events | `GET /api/v1/public/events` (`status = 'active'` + disclosed `legal_name`) |
| `/checkout/[eventId]` & `/order/[reference]` | Simulated checkout | `POST /api/v1/public/orders` + Flutterwave split checkout + verified webhook state |
| `/organizer/events/[id]/tickets` | Browser mock list | `GET /api/v1/organizer/events/:id/tickets` (masked buyer phone `***4821`) |
| `/organizer/events/[id]/transactions` & `/revenue` | Static totals | Derived exclusively from `payment_transactions` + `ledger_entries` |
| `/organizer/events/[id]/ushers` | Prototype assignment UI | `POST /api/v1/organizer/events/:id/ushers` (invite link flow + `usher_assignments`) |
| `/organizer/payout-settings` | Interactive KYC submission, encrypted payout fields, five-minute review URLs, Chief Admin decisions, and sandbox subaccount provisioning | `organizer_payout_accounts` + private `kyc-documents` + Flutterwave subaccounts |

### 7.2 Compliance, Tax & Operational Controls
* **URA EFRIS Commission Invoicing:** A commission-only invoice outbox submits through the configured server-to-server adapter (`EFRIS_ADAPTER_URL` / `EFRIS_ADAPTER_TOKEN`) and never invoices gross ticket face value. The deployment must connect this adapter to the approved EFRIS integration before tax invoices can be issued.
* **7-Year / 5-Year Retention Automation:** Enforce database triggers preventing `UPDATE` or `DELETE` on `ledger_entries`, `check_ins`, and `audit_logs`. Vercel Cron invokes `/api/v1/operations/maintenance` every five minutes to purge rejected KYC documents after **30 days**, schedule verified records for **7 years after final settlement**, and expire reservations.
* **PDPO Data Governance:** Register **PasiTechnologies Limited** with Uganda's Personal Data Protection Office (UGX 100,000/year); strip raw 6-digit PINs from SMS/webhook logs; mask PII in Admin/Usher views.
* **Incident Escalation & Deduplication:** Centralize `createSystemNotification({ category, severity, dedupeKey, message })` with a **15-minute deduplication window** so repeated check failures or webhook retries alert Admins/Chief Admin once per incident without alert fatigue.
* **Privacy-Safe Analytics:** Track operational funnel metrics (checkout started, payment completed, SMS sent, check-in latency) using anonymized `event_id` and `order_id` UUIDs—never logging phone numbers, PINs, or KYC identifiers to analytics.
