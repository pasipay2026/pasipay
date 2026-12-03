# PasiPay Product and Technical Specification

**Status:** Updated specification reflecting corporate umbrella, Flutterwave split-settlement model, and compliance decisions  
**Parent Entity:** PasiTechnologies Limited (Uganda)  
**Product:** PasiPay (Uganda event-ticketing MVP)  
**Implementation policy:** One-page-at-a-time remains the default for unapproved UI work. The user's explicit approval for the production-readiness vertical slice permits coordinated changes across dependent pages, APIs, migrations, and tests.

## 1. Product summary

PasiPay is an event-ticketing software product developed and operated by **PasiTechnologies Limited** in Uganda. It lets public attendees buy event tickets without creating an account, through the website and planned SMS flows. Signed-up users become Organizers by default. Organizers create and manage events, configure ticket types, complete KYC verification for payouts, monitor ticket sales and revenue, and register Ushers. Ushers check tickets online or by SMS. Admins oversee platform activity, while a Chief Admin manages Admin access and oversees platform fee reporting.

The MVP uses **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, **Supabase** (PostgreSQL, Auth, Row Level Security), **Vercel**, **Africa’s Talking** for two-way SMS, and **Flutterwave (v3 Subaccounts / Split Payments)** for payment collection and automatic T+1 direct split settlement.

PasiPay acts strictly as a **ticketing software platform and disclosed commercial agent**. PasiTechnologies Limited does not hold customer or organizer funds; Flutterwave collects buyer payments, splits PasiPay's platform commission from the organizer's share, and settles funds directly on a T+1 business-day schedule.

Each Organizer selects the gateway-processing-fee bearer per event. For ticket face value `F` UGX, PasiPay commission is `round(F × 7%)` and this release's Uganda Mobile Money processing fee is `round(F × 3%)`, each rounded to the nearest whole UGX. Buyer-borne processing is added to the buyer total (`F + processing fee`), while Organizer-borne processing reduces the Organizer allocation (`F − commission − processing fee`). The processing fee is separate from platform commission.

“Offline” checking means SMS as an alternative to the website. Both paths still require cellular connectivity, the SMS provider, and PasiPay’s backend to be reachable; this is not true device-local offline verification.

## 2. Roles and access rules

Every signed-up account starts as an **Organizer**. A public attendee does not sign up. Admin role changes are made by a Chief Admin. The initial Chief Admin is bootstrapped securely during production setup, never through public signup.

| Capability | Attendee (guest) | Organizer | Usher | Admin | Chief Admin |
|---|---:|---:|---:|---:|---:|
| Browse active events and buy tickets | Yes | Yes | Yes | Yes | Yes |
| Create/edit/save draft/suspend own events | No | Yes | No | No | No |
| Submit KYC & configure payout subaccount | No | Yes | No | No | No |
| See own event ticket sales and check-in totals | No | Yes | No | Read-only all events | Read-only all events |
| Manage ticket types/capacity | No | During event setup/edit | No | No | No |
| Register/manage ushers for own event | No | Yes | No | No | No |
| Check tickets online or by SMS | No | No | Yes | No | No |
| See own event’s used-ticket ID and type | No | Yes, summary/records | Yes, check-in records | Read-only all | Read-only all |
| See full buyer list / ticket buyer details | Own purchase only | Own events | No | Read-only, subject to privacy controls | Read-only, subject to privacy controls |
| See financial totals | Own purchase only | Own gross, fees & settled net | No | Platform-wide gross face value, organizer share, and PasiPay commission | Same as Admin |
| Receive split settlements (Flutterwave T+1) | No | Own verified subaccount | No | No | No |
| Approve/reject Organizer KYC for payout activation | No | No | No | Review/flag only | Yes (or designated compliance officer) |
| Change roles / register Admins | No | No | No | No | Yes |
| Create/edit/delete/check tickets manually | No | No | No manual ticket creation/edit/delete; can check only | No | No |

### Role implementation rules

- Use a role enum or constrained role table: `organizer`, `usher`, `admin`, `chief_admin`. Guest attendees are not auth users.
- An Organizer may have Ushers scoped to their events. Enforce event scope in every query and mutation.
- Organizer registration of an Usher requires name and a system-generated temporary password containing five alphanumeric characters, matching the request. Store only a strong password hash. Force password change on first login; rate-limit and lock out repeated attempts. **Five characters is weak for a reusable password and must be revisited before production.**
- Organizers may draft and configure events immediately, but **live split-payout activation is gated behind KYC verification** (valid National ID/Passport/Driving Permit for individuals; Certificate of Incorporation, URA TIN, and Directors' IDs for businesses) and name-matched payout destination details (`POST /v3/subaccounts`).
- Admins are read-only for business records: they cannot create, edit, suspend events; register Ushers or Admins; create or alter tickets; or check tickets.
- Chief Admin has the same business-data restrictions as Admin and may register/change Admin roles and manage compliance/payout governance. Do not add user impersonation unless separately approved.
- All privileged role changes, KYC approvals, account locks, dispute freezes, and administrative data access must be audited.

## 3. Core user flows

### 3.1 Event creation & KYC payout onboarding

Organizer signs in → creates a draft event → enters event details and ticket types/prices/capacities → completes KYC profile and payout destination details (creating a verified Flutterwave subaccount `RS_...`) → reviews → activates event. Organizer can edit a draft and suspend an active event. Suspending an event stops new purchases; it does not invalidate already-issued tickets unless a separately defined cancellation/refund workflow is applied.

### 3.2 Website purchase (Disclosed Agency + Flutterwave Split)

Attendee browses active event (which prominently displays the **Organizer's legal name** as seller and PasiPay as disclosed collection agent) → chooses ticket type and quantity → provides phone number and a security code → confirms purchase → completes Flutterwave checkout (with the Organizer's `subaccount_id` and PasiPay's `transaction_charge` commission split) → system verifies authenticated Flutterwave webhook (`charge.completed`) → tickets are issued with unique system-generated IDs → SMS receipt/ticket details are sent.

No ticket is issued on a client-side claim of payment. Payment callbacks must be authenticated, idempotent, and reconciled. A pending payment must not consume permanent inventory indefinitely.

### 3.3 SMS purchase

Attendee sends a documented event/ticket request to the approved Africa’s Talking route → PasiPay validates event/tier/capacity → initiates payment / replies with purchase instructions → issues a ticket only after confirmed Flutterwave payment → sends ticket details by SMS. Exact SMS grammar and whether Mobile Money is initiated via STK/USSD push or manual instructions remain provider/product decisions.

### 3.4 Ticket checking

An authorized Usher checks a ticket from the website or via SMS. Both channels call the same backend verification operation. On a valid first check, a database transaction changes ticket status from `active` to `used`, records event, usher, time, and channel, and returns the ticket ID and type. A second check returns `already_used`; an unknown or invalid ticket returns `not_found`/`invalid` without changing state.

The requested SMS response also includes the attendee-entered security code. This creates a security conflict if that same code is used to authenticate ownership or recover/replace tickets. See decisions required below; do not expose a recovery secret to Ushers by default.

### 3.5 Lost-ticket replacement

Attendee sends `LOST-TICKET` and the security code by SMS. The request must be associated with the buyer’s verified phone number and an eligible ticket. After the configured replacement fee is successfully collected via Flutterwave, the old ticket is invalidated and a new unique ID is issued. Record the replacement chain and fee. Repeated/duplicate SMS requests must not create multiple replacements or charges.

For SMS `PASIPAY LOST <PIN>`, replace one matching active ticket per request, selecting deterministically from the oldest eligible ticket; repeat the command to replace another ticket from a multi-ticket purchase. The replacement fee follows the existing tier-based policy and is collected through a sandbox Mobile Money prompt. The old ticket remains valid until the replacement payment is verified. Do not charge the original ticket face value again.

Attendees who forget their order PIN can request a short-lived verification code sent to the order's original phone number, then set a new PIN after presenting that code and the high-entropy order reference. Store only salted hashes of both PINs and OTPs, rate-limit requests and guesses, and never reveal whether the order reference and phone matched.

### 3.6 Direct T+1 Split Settlements, Disputes & Ledger Accounting

Under the chosen **Scenario B (Direct Split Settlement)** architecture:
- Flutterwave collects UGX payments and automatically settles the Organizer's net share directly to the Organizer's verified subaccount destination on a **T+1 business-day** schedule, while routing PasiPay's platform commission to PasiTechnologies Limited's primary settlement account.
- PasiPay does **not** hold custodial organizer balances or run a custom manual wallet withdrawal engine. Instead, PasiPay maintains an append-only financial ledger tracking gross ticket face value, gateway fees, PasiPay commission, organizer split amounts, settlement status, and any dispute/refund offsets.
- **Dispute & Refund Protection:** Because T+1 settlements cannot be clawed back by Flutterwave once paid out, PasiPay monitors `charge.dispute.create`, `charge.dispute.lost`, `refund.completed`, and `transfer.completed` webhooks, enforces contractual indemnity and cross-event offset rights in the Organizer Merchant Agreement, and can freeze active event sales or pending splits if a dispute is raised.
- **Disclosed Agent Tax Compliance (URA):** Checkout screens, digital receipts, and EFRIS tax invoices strictly treat PasiTechnologies Limited as a disclosed commercial agent earning commission—never invoicing gross ticket sales under PasiTechnologies' TIN.

## 4. Database schema (Supabase PostgreSQL)

Use UUID primary keys, UTC timestamps (`timestamptz`), foreign keys, check constraints, indexes, soft-disable/status fields where appropriate, and RLS on all exposed tables. Money values are integer UGX amounts; never use floating point. Derive summaries from ledger/transactions or maintain them transactionally, not as unverified client values.

### 4.1 `profiles`

Supabase Auth-linked user profile.

- `id uuid primary key references auth.users(id)`
- `full_name text not null`
- `phone_e164 text unique`
- `role text not null check in ('organizer','usher','admin','chief_admin')`
- `status text not null default 'active' check in ('active','suspended','locked')`
- `must_change_password boolean not null default false`
- `created_at`, `updated_at timestamptz not null`

Never allow public clients to set their own role. Signup flow assigns `organizer` server-side. Chief Admin bootstrap uses a controlled one-time deployment procedure and audit entry.

### 4.2 `organizer_payout_accounts` (KYC & Flutterwave Subaccounts)

Stores Organizer legal identity verification and linked Flutterwave subaccount reference.

- `id uuid primary key`
- `organizer_id uuid not null unique references profiles(id)`
- `legal_entity_type text not null check in ('individual','registered_business')`
- `legal_name text not null` (displayed as disclosed seller at checkout/receipts)
- `nin_or_reg_number text not null` (masked representation only; raw identity and tax identifiers are stored in authenticated ciphertext columns)
- `ura_tin text null` (not populated with the raw TIN)
- `kyc_status text not null default 'pending' check in ('pending','verified','rejected','suspended')`
- `flutterwave_subaccount_id text unique` (e.g. `RS_...`)
- `payout_bank_code text not null`
- `payout_account_masked text not null` (only the final four digits; encrypt full payout, identity, and tax identifiers with server-side AES-256-GCM)
- `verified_at timestamptz null`
- `created_at`, `updated_at timestamptz not null`

### 4.3 `usher_assignments`

Maps Ushers to Organizer/event scope. An Organizer can register Ushers from their dashboard.

- `id uuid primary key`
- `organizer_id uuid not null references profiles(id)`
- `usher_id uuid not null references profiles(id)`
- `event_id uuid null references events(id)` (null may mean all of this Organizer’s events; choose before implementation)
- `status text not null default 'active' check in ('active','revoked')`
- `created_at`, `revoked_at timestamptz`
- unique active assignment constraint as appropriate

### 4.4 `events`

- `id uuid primary key`
- `organizer_id uuid not null references profiles(id)`
- `name text not null`
- `description text null`
- `venue text not null`
- `starts_at timestamptz not null`
- `ends_at timestamptz null`
- `keyword text unique` (SMS identifier, if shared shortcode flow is approved)
- `status text not null check in ('draft','active','suspended','completed','cancelled')`
- `currency char(3) not null default 'UGX'`
- `created_at`, `updated_at`, `activated_at timestamptz`

### 4.5 `ticket_types`

Organizer-defined during event setup; immutable for issued ticket history except carefully controlled edits before sales.

- `id uuid primary key`
- `event_id uuid not null references events(id)`
- `name text not null`
- `description text null`
- `price_ugx bigint not null check (price_ugx >= 0)`
- `capacity integer not null check (capacity >= 0)`
- `status text not null default 'active' check in ('active','paused')`
- `created_at`, `updated_at timestamptz`
- unique `(event_id, name)`

Use reservation/issued counts in a transactional inventory strategy; avoid trusting a mutable `sold_count` supplied by application code.

### 4.6 `orders`

One guest checkout request; no attendee account required.

- `id uuid primary key`
- `event_id uuid not null references events(id)`
- `buyer_phone_e164 text not null`
- `buyer_name text null`
- `security_code_hash text not null` (never store or log raw code)
- `status text not null check in ('pending','paid','failed','expired','disputed','partially_refunded','refunded')`
- `subtotal_ugx bigint not null`
- `platform_fee_ugx bigint not null`
- `organizer_share_ugx bigint not null`
- `provider_fee_ugx bigint not null default 0`
- `total_paid_ugx bigint not null`
- `idempotency_key text unique`
- `created_at`, `paid_at`, `updated_at timestamptz`

Do not return the security-code hash or raw code in any API. Apply attempt limits to verification and replacement requests.

### 4.7 `order_items`

- `id uuid primary key`
- `order_id uuid not null references orders(id)`
- `ticket_type_id uuid not null references ticket_types(id)`
- `quantity integer not null check (quantity > 0)`
- `unit_price_ugx bigint not null`
- `line_total_ugx bigint not null`

### 4.8 `payment_transactions`

- `id uuid primary key`
- `order_id uuid not null references orders(id)`
- `provider text not null default 'flutterwave'`
- `provider_transaction_id text unique`
- `provider_reference text unique`
- `flutterwave_subaccount_id text null`
- `amount_ugx bigint not null`
- `status text not null check in ('initiated','pending','succeeded','failed','disputed','reversed','refunded')`
- `settlement_status text not null default 'pending_t1' check in ('pending_t1','settled_split','failed_transfer','held_dispute')`
- `callback_payload jsonb` (minimize/redact personal data; access restricted)
- `created_at`, `updated_at`, `confirmed_at timestamptz`

### 4.9 `tickets`

One unique system-generated ID per attendee/ticket. A purchase quantity of N issues N ticket rows.

- `id uuid primary key`
- `ticket_code text not null unique` (high entropy, generated server-side; avoid sequential IDs)
- `order_id uuid not null references orders(id)`
- `order_item_id uuid not null references order_items(id)`
- `event_id uuid not null references events(id)`
- `ticket_type_id uuid not null references ticket_types(id)`
- `holder_phone_e164 text not null`
- `status text not null check in ('active','used','replaced','refunded','cancelled')`
- `replaced_by_ticket_id uuid null references tickets(id)`
- `created_at`, `used_at`, `updated_at timestamptz`

### 4.10 `check_ins`

Append-only record of every attempted/accepted check.

- `id uuid primary key`
- `ticket_id uuid null references tickets(id)`
- `event_id uuid not null references events(id)`
- `usher_id uuid null references profiles(id)` (SMS sender maps to assigned usher)
- `channel text not null check in ('web','sms')`
- `result text not null check in ('valid','already_used','not_found','unauthorized','system_error')`
- `request_id text unique`
- `created_at timestamptz not null`

Only the backend transaction/RPC may move an active ticket to used. A unique conditional constraint or row lock prevents simultaneous successful check-ins.

### 4.11 `ticket_replacements`

- `id uuid primary key`
- `old_ticket_id uuid not null references tickets(id)`
- `new_ticket_id uuid unique references tickets(id)`
- `requested_phone_e164 text not null`
- `fee_ugx bigint not null`
- `payment_transaction_id uuid null references payment_transactions(id)`
- `status text not null check in ('requested','fee_pending','completed','rejected','failed')`
- `created_at`, `completed_at timestamptz`
- unique successful replacement per old ticket

### 4.12 `ledger_entries`

Append-only financial source of truth for ticket face value, PasiPay agency commission, organizer split allocation, replacement fees, disputes/reversals, and offset adjustments.

- `id uuid primary key`
- `event_id uuid null references events(id)`
- `order_id uuid null references orders(id)`
- `owner_type text not null check in ('organizer','platform')`
- `owner_id uuid null references profiles(id)` (null for platform)
- `entry_type text not null` (sale_split_credit, agency_commission, provider_fee, dispute_debit, refund_debit, offset_adjustment)
- `amount_ugx bigint not null` (signed)
- `reference_type text not null`
- `reference_id uuid not null`
- `created_at timestamptz not null`

### 4.13 `sms_messages`

Operational records for deduplication and delivery tracking.

- `id uuid primary key`
- `provider_message_id text unique`
- `direction text not null check in ('inbound','outbound')`
- `phone_e164 text not null`
- `message_type text not null`
- `related_order_id uuid null references orders(id)`
- `related_ticket_id uuid null references tickets(id)`
- `status text not null`
- `failure_code text null`
- `created_at`, `delivered_at timestamptz`

Do not persist raw message bodies containing security codes longer than operationally required. Prefer a sanitized body or command metadata.

### 4.14 `system_notifications` and `audit_logs`

- Notifications: `id`, `severity`, `category`, `event_id`, `dedupe_key`, `message`, `status`, `created_at`, `resolved_at`.
- Audit logs: `id`, `actor_id`, `action`, `entity_type`, `entity_id`, `metadata jsonb` (redacted), `created_at`, `request_id`.

On ticket-check system failure or payment dispute alert, create a deduplicated incident notification and notify all Admins and the Chief Admin through the configured channels. Avoid sending buyer secrets or full phone numbers in alerts.

## 5. API endpoint map

Use Next.js Route Handlers under `/api/v1`. All JSON endpoints use server-side auth/role checks, Zod-like schema validation, rate limits, and consistent error envelopes. Public endpoints have stricter abuse protection. Mutations accept an idempotency key where retries are possible.

### Public / attendee

| Method and path | Purpose |
|---|---|
| `GET /api/v1/public/events` | List active public events (including disclosed Organizer legal name) |
| `GET /api/v1/public/events/:eventId` | Event details, disclosed seller identity, and active ticket types |
| `POST /api/v1/public/orders` | Start guest checkout; collect phone, security code, ticket types/quantities; reserve capacity |
| `GET /api/v1/public/orders/:reference` | Limited order status lookup with signed/unguessable reference and rate limits |
| `POST /api/v1/public/orders/:id/payment` | Initialize Flutterwave payment with Organizer `subaccount_id` and commission split |
| `POST /api/v1/public/ticket-replacements` | Start replacement request after phone + security-code validation; collect configured fee |

### Provider webhooks (Africa's Talking & Flutterwave)

| Method and path | Purpose |
|---|---|
| `POST /api/v1/webhooks/africastalking/inbound-sms` | Validate provider request, dedupe message, parse approved commands, respond/queue reply |
| `POST /api/v1/webhooks/africastalking/delivery` | Update outbound SMS delivery status |
| `POST /api/v1/webhooks/flutterwave` | Verify Flutterwave `verif-hash` signature, dedupe, handle `charge.completed`, `charge.dispute.create`, `charge.dispute.lost`, `refund.completed`, and `transfer.completed` |

Webhook security must verify Flutterwave's secret hash (`verif-hash`) and confirm transaction status via Flutterwave's verify endpoint before issuing tickets. Never trust IP/source fields alone.

### Organizer

| Method and path | Purpose |
|---|---|
| `GET /api/v1/organizer/dashboard` | Own event/revenue/T+1 settlement summary |
| `GET /api/v1/organizer/payout-account` | Read KYC verification status and linked Flutterwave subaccount summary |
| `POST /api/v1/organizer/payout-account` | Submit KYC details and register Flutterwave subaccount (`POST /v3/subaccounts`) |
| `GET /api/v1/organizer/events` | List own events |
| `POST /api/v1/organizer/events` | Create draft event with ticket types |
| `GET /api/v1/organizer/events/:id` | Read own event and sales summary |
| `PATCH /api/v1/organizer/events/:id` | Edit permitted event fields/ticket types subject to sales constraints |
| `POST /api/v1/organizer/events/:id/activate` | Validate event details & verified KYC/subaccount, then activate event |
| `POST /api/v1/organizer/events/:id/suspend` | Suspend own event and stop new sales |
| `GET /api/v1/organizer/events/:id/tickets` | View own event ticket records and usage state under privacy policy |
| `GET /api/v1/organizer/events/:id/transactions` | View orders, payment states, and T+1 split settlement status |
| `GET /api/v1/organizer/events/:id/revenue` | Show gross face value, PasiPay commission, gateway fees, and net settled to subaccount |
| `GET /api/v1/organizer/events/:id/ushers` | List own event Ushers |
| `POST /api/v1/organizer/events/:id/ushers` | Create Usher identity/assignment; return one-time temporary credential only once |
| `POST /api/v1/organizer/ushers/:id/revoke` | Revoke access |

### Usher

| Method and path | Purpose |
|---|---|
| `POST /api/v1/usher/check-ins` | Check one ticket; atomically consume it; record channel and usher |
| `GET /api/v1/usher/events/:eventId/check-ins` | View permitted used-ticket ID/type records for assigned event(s) |
| `POST /api/v1/usher/password/change` | Change temporary password at first login |

The SMS check command must resolve the sender phone to an active Usher assignment. Exact command syntax/shortcode approval is a launch dependency. Do not allow an arbitrary public number to check tickets.

### Admin and Chief Admin

| Method and path | Purpose |
|---|---|
| `GET /api/v1/admin/dashboard` | Platform totals: face value, organizer split share, PasiPay commission, and event status counts |
| `GET /api/v1/admin/organizers` | Read-only organizer list and KYC verification status |
| `GET /api/v1/admin/events` | Read-only event list and active/suspended states |
| `GET /api/v1/admin/events/:id` | Read-only event, sales, ticket/check-in summaries |
| `GET /api/v1/admin/transactions` | Read-only transactions, split settlement status, and dispute flags |
| `GET /api/v1/admin/tickets` | Read-only ticket status and usage records, with data minimization |
| `GET /api/v1/admin/notifications` | Read and resolve operational/dispute notifications |
| `GET /api/v1/admin/audit-logs` | Read audit history, restricted to authorized staff |
| `POST /api/v1/chief-admin/admins` | Chief Admin creates Admin account/invitation |
| `PATCH /api/v1/chief-admin/admins/:id` | Chief Admin changes Admin status/role within allowed roles |
| `PATCH /api/v1/chief-admin/organizers/:id/kyc` | Chief Admin approves/rejects Organizer KYC and enables payout subaccount |

No general admin endpoint may mutate events, ticket types, ticket state, check-in state, or usher assignments. No endpoint may create a `chief_admin` role.

## 6. Frontend page routes

Use a shared responsive Next.js App Router shell, Tailwind design tokens, accessible components, and PWA installability. Protect routes server-side as well as in the client. Public routes must not leak private organizer/admin data.

### Public and attendee

- `/` — public landing page (identifying PasiPay as a product of PasiTechnologies Limited)
- `/events` — browse active events
- `/events/[eventId]` — event details (with disclosed Organizer seller name) and ticket selection
- `/checkout/[eventId]` — guest checkout, disclosed seller notice, phone and security-code entry, Flutterwave payment step
- `/order/[reference]` — limited status/confirmation view
- `/help` — ticket SMS, lost-ticket, refund/dispute policy, and support guidance

### Authentication

- `/auth/sign-in`
- `/auth/sign-up` — all new accounts receive Organizer role server-side
- `/auth/forgot-password`
- `/auth/change-password` — mandatory for temporary Usher credentials

### Organizer (`/organizer`)

- `/organizer` — overview, sales, T+1 settled revenue, used tickets, replacements
- `/organizer/events` — event list and statuses
- `/organizer/events/new` — create event and ticket types
- `/organizer/events/[eventId]` — event overview
- `/organizer/events/[eventId]/edit` — edit draft/permitted details
- `/organizer/events/[eventId]/tickets` — sold, used, replaced ticket records
- `/organizer/events/[eventId]/transactions` — order/payment and T+1 split records
- `/organizer/events/[eventId]/revenue` — gross face value, fees, commission, Organizer allocation, and net settled to subaccount
- `/organizer/events/[eventId]/ushers` — register/revoke Ushers
- `/organizer/events/[eventId]/sales` — legacy URL that redirects to the transactions page
- `/organizer/payout-settings` — KYC verification and Flutterwave split subaccount setup
- `/organizer/withdrawals` — legacy URL that redirects to payout settings; no manual withdrawal or custodial wallet flow
- `/organizer/settings` — organizer profile/security

### Usher (`/usher`)

- `/usher` — assigned events, permitted check-in summary, and the single ticket-check flow
- `/usher/check` — legacy URL that redirects to `/usher`
- `/usher/events/[eventId]/check-ins` — assigned event’s checked ticket ID/type records

### Admin (`/admin`)

- `/admin` — platform-wide read-only summary
- `/admin/organizers` — organizers and KYC review queue
- `/admin/events`
- `/admin/events/[eventId]`
- `/admin/transactions`
- `/admin/tickets`
- `/admin/notifications`
- `/admin/audit-logs`

### Chief Admin

- `/chief-admin/admins` — register/manage Admin accounts
- `/chief-admin/kyc-approvals` — approve/suspend Organizer KYC & payout subaccounts

## 7. Security, privacy, and reliability requirements

- Supabase RLS is defense in depth, not the only authorization layer. Keep service-role credentials server-only; never expose them to browser bundles.
- Enforce Organizer ownership and Usher event assignment in server queries and RLS policies.
- Store attendee security codes only as salted strong hashes; never log raw codes, include them in analytics, or return them through standard order APIs.
- Use rate limits and lockout/backoff for login, ticket checks, security-code attempts, SMS commands, checkout, and replacement requests.
- Use cryptographically random ticket IDs with enough entropy, unique database constraints, and no sequential enumeration.
- Payment processing and ticket issuance must be idempotent. Use database transactions/RPC for inventory, ticket issuance, replacement, and check-in state transitions.
- Verify Flutterwave webhook authenticity (`verif-hash`) and re-verify payment status via API before issuing tickets. Keep webhook secrets in Vercel environment variables; rotate them and separate environments.
- Keep append-only financial ledger and audit records for at least 5 years per URA Tax Procedures Code Act requirements. Reconcile Flutterwave split logs with PasiPay ledger entries.
- Register **PasiTechnologies Limited** with Uganda's Personal Data Protection Office (PDPO) and minimize personal data visible to Ushers and Admins. Define retention and deletion rules for phone numbers, messages, KYC documents, callback payloads, and logs.
- Failure of online or SMS checking must fail closed: do not mark a ticket used without a successful transaction. Return a clear retry/fallback message. Create a deduplicated incident alert and notify Admins and Chief Admin per the agreed policy.
- Design SMS replies to fit GSM/Unicode length and account for concatenated-message costs and delivery delays.
- PWA caching must never cache sensitive organizer/admin pages or ticket/security responses for offline access.

## 8. Proposed implementation sequence

1. Confirm open product decisions below and repository conventions.
2. Define Supabase migrations, RLS policy plan, role bootstrap and local/dev environment.
3. Build only the requested page at a time; first is Organizer event creation (`/organizer/events/new`).
4. Implement event/ticket setup, KYC payout setup, and draft/activation behavior with typed mock data before live payments.
5. Add guest checkout and Flutterwave split-payment abstraction after Flutterwave Uganda marketplace pre-approval, subaccount destination rules (bank vs. MoMo), and fee-bearer configuration are confirmed.
6. Add ticket delivery, usher web/SMS check paths, replacement flow, dispute webhooks, and reconciliation ledger.
7. Build Admin/Chief Admin read-only operations, KYC approval queue, and audited privileged actions before a live pilot.

Do not implement SomaBridge (schools), retail, fuel, e-commerce, or multi-vertical abstraction in the PasiPay MVP codebase.

## 9. Decisions still required before production implementation

1. **Flutterwave Uganda Subaccount Destination & Marketplace Pre-Approval:** Confirm in writing with Flutterwave Uganda (`hi@flutterwavego.com`) that PasiTechnologies' merchant account is pre-approved as a marketplace/ticketing platform and whether collection subaccounts can settle directly to MTN/Airtel Mobile Money wallets or require Ugandan bank accounts (with branch codes).
2. **Fee Bearer Model — Resolved:** The Organizer chooses the gateway-processing-fee bearer per event during event setup. The current Mobile Money model is documented under the confirmed implementation decisions.
3. **Security code conflict:** The attendee’s security code is requested both for ticket replacement and to be returned to the usher in the SMS check response. Returning a recovery secret undermines its secrecy. Decide whether the usher should instead enter the code and receive only “match/no match,” or whether the attendee code is a non-secret confirmation value.
4. **Check-failure & dispute alerts:** Define what counts as a check failure, deduplication/escalation windows, and automated event/payout freeze rules when `charge.dispute.create` webhooks arrive.
5. **Security code policy:** Choose length/format, confirmation during checkout, hashing algorithm, failed-attempt limits, reset/recovery procedure, and whether it is entered online and via SMS.
6. **Ticket capacity reservation:** Choose reservation expiry and cancellation behavior for unpaid checkout sessions.
7. **Ticket replacement fee:** Set fee, collection method via Flutterwave, phone matching rules, whether code alone is sufficient, and behavior if fee payment succeeds but SMS delivery fails.
8. **Usher account model:** Confirm whether a single Usher can serve several events/organizers and whether the 5-character temporary password must be replaced at first login (recommended).
9. **Organizer edit/suspend limits:** Define which event/ticket fields may change after sales begin, and what happens to sold tickets when an event is suspended, cancelled, or rescheduled.
10. **Admin data visibility & Africa’s Talking shortcode:** Specify Admin PII visibility boundaries and confirm Africa’s Talking Uganda SMS setup, shortcode/keyword approval, callback security, and commercial terms.

## 10. Source decisions captured from project discussion

- **Corporate Umbrella:** PasiTechnologies Limited is the parent software company; PasiPay is its event-ticketing product (kept strictly separate in code and accounting from SomaBridge and future products).
- **Payment Architecture (Scenario B):** PasiPay uses **Flutterwave v3 Subaccounts** with **automatic T+1 direct split settlement**—Flutterwave settles the organizer's share directly to their KYC-verified account and routes only PasiPay's commission to PasiTechnologies Limited. PasiPay does not hold custodial organizer funds.
- **Disclosed Agency & URA Compliance:** PasiTechnologies acts strictly as a disclosed commercial agent; checkout and receipts display the Organizer's legal name, and EFRIS invoices are issued only for PasiPay's commission.
- **KYC & Dispute Guardrails:** Organizers complete KYC verification before subaccount payout activation; Organizer agreements include refund indemnity and cross-event offset clauses.
- Public attendee purchases without account signup; signup defaults to Organizer.
- Usher checks online or by SMS and sees checked ticket ID/type; cannot see the buyer list or create/edit/delete tickets.
- Admin has read-only platform-wide visibility; Chief Admin has Admin visibility, can register Admins, and oversees KYC/governance.
- Ticket IDs are generated by PasiPay; ticket types are defined by Organizer during event setup; online and SMS checking share the same one-use ticket logic.

### Implementation decisions confirmed by the user

- Start with a local Supabase project. Email/password signup requires a name and assigns the Organizer role server-side; local email confirmation is off, while production confirmation is on.
- Usher access is provided through an invitation link, superseding the five-character temporary-password proposal above.
- Guest checkout reservations expire after 15 minutes.
- The Organizer chooses the gateway-processing-fee bearer for each event during setup. For ticket face value `F` UGX, the platform commission is `round(F × 7%)` and the modeled Uganda Mobile Money processing fee is `round(F × 3%)`, each rounded to the nearest whole UGX. Buyer-borne fees are added to the buyer's total; Organizer-borne fees are deducted from the Organizer's allocation. The processing fee is not part of PasiPay's commission. This release offers Mobile Money checkout only.
- Attendee security codes are six numeric digits, stored only as salted hashes. Limit verification to five attempts per 15 minutes; recovery must use phone verification. Ushers receive only a match/no-match result and never see the code.
- Payments and SMS must remain sandbox-only until provider and compliance approvals are complete. Do not add production provider credentials or claim a sandbox payment is a real purchase.
- KYC documents use private storage, Chief Admin-only review access, 5-minute signed review URLs, and the 7-year verified / 30-day rejected retention schedule documented in `docs/PASIPAY_PROVIDER_AND_KYC_SPEC.md`.

## 11. Visual and interaction direction

Use **white as the main background, near-black for text, orange for primary actions, and green for success states**. That gives the app clear contrast and keeps green available for meaningful status feedback.

| Use | Color |
|---|---|
| Main background | White `#FFFFFF` |
| Page sections and cards | Very light warm gray `#F7F7F5` |
| Main text and headings | Near-black `#171717` |
| Secondary text | Dark gray `#5A5A5A` |
| Primary buttons and key links | Orange `#E87524` with white text |
| Button hover/pressed | Deep orange `#C95712` |
| Success messages and confirmed states | Dark green `#187A45` |
| Success background | Pale green `#EAF5EE` |
| Borders and dividers | Light gray `#E4E4E1` |

Use orange sparingly for the main action on a screen, such as **Create event**, **Continue**, or **Activate event**. Keep ordinary text black or gray, and use green for success feedback rather than general decoration.
