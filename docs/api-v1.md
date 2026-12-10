# PasiPay API v1

Route handlers live under `/api/v1`. Successful responses use `{ "data": ... }`; errors use `{ "error": { "code": "...", "message": "..." } }`. Responses are not cached. List endpoints accept `limit` and `offset` (default 25, maximum 100; public events maximum 50) and return pagination metadata.

**Release mode:** Provider onboarding and routing approvals are documented in [PASIPAY_PROVIDER_AND_KYC_SPEC.md](./PASIPAY_PROVIDER_AND_KYC_SPEC.md), but payment and SMS execution remains sandbox-only. Do not use production credentials or treat sandbox confirmations as real transactions without separate compliance and live-launch approval.

All authenticated routes enforce the signed-in profile role and active status on the server. Database RLS/RPC checks remain in force. Ticket and finance APIs omit buyer phone numbers, security codes, ticket codes, and provider callback payloads unless strictly required.

## Authentication

| Method and path | Behavior |
|---|---|
| `POST /auth/signup`, `POST /auth/login` | Create an Organizer account or establish a session |
| `GET /auth/session`, `POST /auth/logout` | Read the current user or end the session |
| `POST /auth/password-reset`, `PATCH /auth/password` | Request reset or change the signed-in user's password |

These handlers use the same success/error envelope and database-backed rate limiter as the other v1 handlers.

## Public and attendee

| Method and path | Behavior |
|---|---|
| `GET /public/events` | Paginated active catalog with seller identity and the event's gateway-fee bearer |
| `GET /public/events/:eventId` | Public event details and active ticket types |
| `POST /public/orders` | Creates an idempotent guest order and 15-minute inventory reservation using the event's snapshotted fee bearer |
| `GET /public/orders/:reference` | Limited status lookup for a high-entropy reference |
| `POST /public/orders/:orderId/payment` | Starts a sandbox-only Uganda Mobile Money charge using the verified Organizer subaccount and the saved fee split |
| `POST /public/ticket-replacements` | Validates the old ticket and PIN, reserves its replacement fee, starts Mobile Money payment, and replaces the ticket only after verified payment |
| `POST /public/security-code/recovery` | Request a five-minute phone OTP (`phase: "request"`) or verify it and replace the paid order's six-digit PIN (`phase: "confirm"`); responses do not disclose whether an order matched |

The Organizer selects the gateway-fee bearer for each event. For ticket face value `F` UGX, PasiPay commission is `round(F × 7%)` and Uganda Mobile Money processing is `round(F × 3%)`, each rounded to the nearest whole UGX. Buyer-borne processing is added to the buyer total (`F + processing fee`); Organizer-borne processing is deducted from the Organizer allocation (`F − commission − processing fee`). The processing fee is separate from PasiPay commission. These rates and sandbox-only limitation apply to this release; card checkout is not enabled.

## Organizer

| Method and path | Behavior |
|---|---|
| `GET /organizer/dashboard` | Event counts and append-only ledger totals |
| `GET, POST /organizer/payout-account` | Read own masked payout/KYC summary; submit multipart identity, payout, and private KYC documents |
| `GET, POST /organizer/events` | List owned events; create a draft with ticket types and gateway-fee bearer (`POST` requires `Idempotency-Key`; database creation failures return `503`, invalid input returns `400`) |
| `GET, PATCH /organizer/events/:id` | Read event and ticket types; update complete draft details only |
| `POST /organizer/events/:id/activate` | Activate only with database-verified KYC and payout destination |
| `POST /organizer/events/:id/suspend` | Stop new sales for an active owned event |
| `GET /organizer/events/:id/tickets` | Paginated ticket status records without ticket codes or buyer contact details |
| `GET /organizer/events/:id/transactions` | Paginated payment/settlement records without buyer PII |
| `GET /organizer/events/:id/revenue` | Aggregated ledger amounts |
| `GET, POST /organizer/events/:id/ushers` | Read assignments; create a one-time invitation link scoped to all events for this Organizer |
| `POST /organizer/ushers/:assignmentId/revoke` | Revoke that Usher's assignments for this Organizer |

Invitation creation requires server-only `SUPABASE_SERVICE_ROLE_KEY` and canonical `NEXT_PUBLIC_SITE_URL`. The returned action link is sensitive and should be delivered securely.

## Usher

| Method and path | Behavior |
|---|---|
| `POST /usher/check-ins` | Requires ticket code, event ID, and six-digit security code; atomic ticket consumption; returns only a security-code match result and ticket ID/type after a match |
| `GET /usher/events/:eventId/check-ins` | Paginated successful check-ins for assigned events |
| `POST /usher/password/change` | Change the signed-in active Usher's password |

Security-code verification expects a salted PostgreSQL `crypt`/bcrypt hash and is limited to five attempts per order in a rolling 15-minute window. Order creation stores codes using the same bcrypt-compatible `crypt(code, gen_salt('bf'))` format. SMS commands are sandbox-only and require the Africa's Talking shared-secret callback token.

The order-status page provides PIN recovery for paid or disputed orders. Recovery requires the order reference and the original buyer phone number. Verification codes expire after five minutes and allow at most five guesses; the replacement PIN is never returned by the API.

The inbound SMS grammar is `PASIPAY BUY <EVENT> <TIER> <QTY> <PIN>`, `PASIPAY LOST <PIN>`, or `PASIPAY CHECK <TICKET> <PIN>`. A LOST request selects the oldest eligible active ticket matching the sender's phone and PIN, one ticket per request, and starts the sandbox Mobile Money replacement fee prompt. The prior ticket remains valid until verified payment; a completed replacement's ticket code is sent through the confirmation SMS outbox. Successful command replies are sent by the server's Africa's Talking client and recorded as outbound SMS; the callback's `delivery_status: accepted` means the provider accepted the message, not that the handset received it.

## Admin and Chief Admin

| Method and path | Behavior |
|---|---|
| `GET /admin/dashboard` | Platform event counts and ledger totals |
| `GET /admin/organizers` | Organizer identity/status and minimal KYC status (no phone, bank, or document data) |
| `GET /admin/events`, `GET /admin/events/:id` | Read-only event and aggregate ticket/check-in data |
| `GET /admin/transactions`, `GET /admin/tickets` | Read-only, paginated finance/ticket records with sensitive fields omitted |
| `GET, PATCH /admin/notifications` | List alerts; resolve an alert through an audited database operation |
| `GET /admin/audit-logs` | Paginated audit history |
| `GET, POST /chief-admin/admins` | Read Admins; create an Admin invitation and assign the role atomically. `POST` returns an invitation URL for secure manual delivery; it does not email the link |
| `PATCH /chief-admin/admins/:id` | Change an existing Admin role (`admin` or `organizer`) and account status through an audited database operation |
| `GET /chief-admin/organizers/:id/kyc-files` | Issue private document review URLs valid for five minutes and audit each view |
| `PATCH /chief-admin/organizers/:id/kyc` | Approve after required-document checks, account-name match (≥85%, or documented beneficial-ownership override), and sandbox subaccount provisioning; reject or suspend with a reason |
| `POST /chief-admin/payments/:paymentId/refund` | Request one idempotent full refund for a verified ticket-sale transaction; partial refunds are rejected |

## Scheduled operations

These server-only POST routes require `Authorization: Bearer <CRON_SECRET>`. Vercel Cron invokes the configured routes with GET; the API maps only these three scheduled paths to their POST handlers. `vercel.json` schedules SMS delivery every minute and maintenance/EFRIS processing every five minutes. Set `CRON_SECRET` in the Vercel project environment:

| Method and path | Behavior |
|---|---|
| `POST /operations/sms-outbox` | Send queued ticket confirmations, retry failures with backoff, and alert after five attempts |
| `POST /operations/maintenance` | Purge expired KYC objects/metadata and expire 15-minute reservations |
| `POST /operations/efris-invoices` | Submit commission-only invoice outbox records to the configured EFRIS adapter and retry failures |

## Provider callbacks

Flutterwave callbacks require a constant-time `verif-hash` match. Successful charges are verified server-side for status, reference, currency, and exact amount before fulfillment; `charge.dispute.create`, `charge.dispute.lost`, `refund.completed`, and transfer callbacks are idempotently recorded. Africa's Talking callbacks require the configured shared-secret token, avoid storing inbound message bodies/PINs, and deduplicate provider message IDs. Command replies are sent server-side; a retry of an inbound callback can resend its stored sanitized reply if the previous outbound send failed. The response's `delivery_status: accepted` is not a handset delivery confirmation. Delivery reports update outbound message state and alert on failed command/recovery replies; queued ticket confirmations retain bounded retries.

## Runtime configuration

The database-backed rate limiter, provider callbacks, and scheduled jobs require server-only `SUPABASE_SERVICE_ROLE_KEY`, sandbox credentials, and `CRON_SECRET`. KYC encryption requires `PAYOUT_ENCRYPTION_KEY` containing a base64-encoded 32-byte key. EFRIS submission requires the approved `EFRIS_ADAPTER_URL` and `EFRIS_ADAPTER_TOKEN`; this adapter receives PasiPay's commission only. `NEXT_PUBLIC_SITE_URL` must be the canonical origin used for invitation links. Never expose service-role keys, provider secrets, encryption keys, or signed KYC URLs in browser code or commit them.
