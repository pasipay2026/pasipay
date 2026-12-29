# PasiPay API v1

Route handlers live under `/api/v1`. Successful responses use `{ "data": ... }`; errors use `{ "error": { "code": "...", "message": "..." } }`. Responses are not cached. List endpoints accept `limit` and `offset` (default 25, maximum 100; public events maximum 50) and return pagination metadata.

**Current integration:** Pesapal uses its live API exclusively; live credentials and the registered production IPN must be configured before checkout is available. Paid attendees retrieve and save QR tickets from the order page. Organizer payouts are manual after the event and Pesapal settlement, with two distinct Chief Admin actions. The app targets Cloudflare Workers/OpenNext and retains Supabase.

All authenticated routes enforce the signed-in profile role and active status on the server. Database RLS/RPC checks remain in force. Ticket and finance APIs omit buyer phone numbers, security codes, ticket codes, and provider callback payloads unless strictly required.

## Authentication

| Method and path | Behavior |
|---|---|
| `POST /auth/signup`, `POST /auth/login` | Create an Attendee or Organizer account, request Usher access with an Organizer ID, or establish a session |
| `GET /auth/session`, `POST /auth/logout` | Read the current user or end the session |
| `POST /auth/password-reset`, `PATCH /auth/password` | Request reset or change the signed-in user's password |

These handlers use the same success/error envelope and database-backed rate limiter as the other v1 handlers.

## Public and attendee

| Method and path | Behavior |
|---|---|
| `GET /public/events` | Paginated active, non-ended catalog with seller identity and the event's gateway-fee bearer |
| `GET /public/events/:eventId` | Public event details and active ticket types |
| `POST /public/orders` | Requires an active Attendee session; creates an idempotent 15-minute reservation and links it to that Attendee using the event's snapshotted fee bearer |
| `GET /public/orders/:reference` | Limited order-status lookup |
| `GET /public/orders/:reference/tickets` | Retrieve issued tickets and QR data after payment is confirmed |
| `POST /public/orders/:orderId/payment` | Starts Pesapal checkout for a valid reservation; linked orders require the owning Attendee's session. Legacy unlinked guest orders remain payable through their existing order flow. Fulfillment occurs only after server-side Pesapal verification |
| `POST /public/ticket-replacements` | Disabled; ticket replacement is unavailable until a Pesapal-based flow is implemented |
| `POST /public/security-code/recovery` | Retired; returns HTTP 410 because no recovery message provider is enabled |

PasiPay commission remains 7%. For events configured as buyer-borne, the Pesapal processing fee is 3.5% of the final amount paid: it is grossed up from the ticket subtotal, rounded to the nearest UGX, and added to checkout. Organizer-borne fees are reconciled against the actual Pesapal settlement and deducted from the Organizer payout; buyer-borne settlement fees are recorded but are not deducted from that payout. All environments use Pesapal's live API and accept redirects only from its live checkout host. Do not run manual checkouts in development or staging; use mocked payment responses for testing.

Tickets and QR codes are available from the paid order page. Attendees can print them to PDF or take screenshots for entry. New tickets use a 9-character random code displayed as `XXX-XXX-XXX`; the QR contains this same code, never an attendee PIN. Existing longer ticket codes remain accepted for previously saved QR tickets. Check-in authorization and one-time ticket consumption are enforced by the server/database.

## Organizer

| Method and path | Behavior |
|---|---|
| `GET /organizer/dashboard` | Event counts and append-only ledger totals |
| `GET, POST /organizer/payout-account` | Read own masked payout/KYC summary; submit multipart identity details and private KYC documents (payout setup is separate) |
| `POST /organizer/payout-destination` | Submit a separate encrypted bank, PayPal email, or Mobile Money destination for Chief Admin review; the Organizer sees only a masked destination |
| `POST /organizer/events/:id/payout-request` | Request payout processing for an ended, settled event with verified KYC and payout details |
| `GET, POST /organizer/events` | List owned events; create a draft with ticket types and gateway-fee bearer; event start dates must be tomorrow or later in Kampala time (`POST` requires `Idempotency-Key`; database creation failures return `503`, invalid input returns `400`) |
| `GET, PATCH /organizer/events/:id` | Read event and ticket types; update complete draft details only |
| `POST /organizer/events/:id/activate` | Activate only with database-verified KYC and payout destination |
| `POST /organizer/events/:id/suspend` | Stop new sales for an active owned event |
| `GET /organizer/events/:id/tickets` | Paginated ticket status records without ticket codes or buyer contact details |
| `GET /organizer/events/:id/transactions` | Paginated payment/settlement records without buyer PII |
| `GET /organizer/events/:id/revenue` | Aggregated ledger amounts |
| `GET /organizer/ushers` | Read Usher requests and the Organizer's active events for event-scoped approval |
| `POST /organizer/ushers/:assignmentId/status` | Approve an Usher with selected active `event_ids`, or revoke their access |
| `POST /organizer/ushers/:assignmentId/revoke` | Revoke that Usher's assignments for this Organizer |

Usher access is requested during sign-up using the Organizer's ID. Organizers review requests in Organizer settings and must select one or more active events when approving; access is limited to those events. Ushers do not receive automatic access to future events.

## Usher

| Method and path | Behavior |
|---|---|
| `POST /usher/check-ins` | QR scans and manual checks are available from midnight on the event date in Kampala time; earlier attempts return a friendly message without ticket details or check-in |
| `GET /usher/events/:eventId/check-ins` | Paginated successful check-ins for assigned events |
| `POST /usher/password/change` | Change the signed-in active Usher's password |

Legacy provider and ticket-replacement routes are blocked. QR verification is performed by the `check_ticket_qr` database function and is restricted to active Ushers assigned to the event.

The attendee PWA caches only its offline app shell and static assets in the service worker. On the signed-in device, it separately saves the profile, My Tickets list, and ticket QR details opened from My Tickets in browser storage for offline viewing. These copies can be stale, cannot be used to confirm a current payment or check-in status, and are cleared after a successful sign-out or when another account is used on the device. Private HTML and API responses are not cached.

## Admin and Chief Admin

| Method and path | Behavior |
|---|---|
| `GET /admin/dashboard` | Operational counts and cumulative Organizer earnings after recorded fees, plus PasiPay's net commission and replacement-fee revenue |
| `GET /admin/organizers` | Organizer identity/status and minimal KYC status (no phone, bank, or document data) |
| `GET /admin/events`, `GET /admin/events/:id` | Read-only event and aggregate ticket/check-in data |
| `GET /admin/transactions`, `GET /admin/tickets` | Read-only, paginated finance/ticket records with sensitive fields omitted |
| `GET, PATCH /admin/notifications` | List alerts; resolve an alert through an audited database operation |
| `GET /admin/audit-logs` | Paginated audit history |
| `GET /chief-admin/admins` | Read administrative accounts |
| `POST /chief-admin/admins` | Assign or change a registered account's role to `admin` or `chief_admin`; status and sign-in details are unchanged |
| `DELETE /chief-admin/admins/:id` | Restore an Admin account to its previously recorded non-admin role |
| `GET /chief-admin/organizers/:id/kyc-files` | Issue private document review URLs valid for five minutes and audit each view |
| `PATCH /chief-admin/organizers/:id/kyc` | Approve after required identity-document checks; reject or suspend with a reason |
| `GET, PATCH /chief-admin/organizers/:id/payout-destination` | Audit-log access to pending payout details for review; separately approve or reject the destination |
| `GET, POST /chief-admin/event-payouts` | Review Organizer withdrawal requests, reconcile eligible post-event payouts, and record Pesapal settlement details to request the first approval |
| `POST /chief-admin/event-payouts/:payoutId/confirm` | Approve a payout as a different active Chief Admin |
| `POST /chief-admin/event-payouts/:payoutId/complete` | Record the actual Organizer transfer reference only after the external payout is sent |
| `POST /chief-admin/payments/:paymentId/refund` | Submit an idempotent full Pesapal refund request; partial refunds are rejected and request acceptance is not treated as refund completion |

## Scheduled operations

These server-only POST routes require `Authorization: Bearer <CRON_SECRET>`. The Cloudflare cron worker runs maintenance every five minutes:

| Method and path | Behavior |
|---|---|
| `POST /operations/maintenance` | Purge expired KYC objects/metadata and expire 15-minute reservations |

## Provider callbacks

`POST /webhooks/pesapal` accepts Pesapal IPN notifications and verifies transaction status server-side (tracking ID, merchant reference, exact amount, currency, and successful status) before fulfillment. Removed legacy provider callback paths return HTTP 410.

## Runtime configuration

The database-backed rate limiter, Pesapal callbacks, and scheduled jobs require server-only `SUPABASE_SERVICE_ROLE_KEY`, live Pesapal consumer credentials, the registered production IPN ID, and `CRON_SECRET`. Pesapal refunds additionally require `PESAPAL_REFUND_USERNAME`. KYC encryption requires `PAYOUT_ENCRYPTION_KEY` containing a base64-encoded 32-byte key. `NEXT_PUBLIC_SITE_URL` must be the canonical origin used for invitation links. Never expose service-role keys, provider secrets, encryption keys, or signed KYC URLs in browser code or commit them.
