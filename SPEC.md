# PasiPay Product and Engineering Specification

## Product and roles

PasiPay is an event-ticketing product operated by Mastad in Uganda. Public attendees can browse events; the current ticket checkout requires an account and sign-in. Public signup creates Organizer accounts; Ushers are invited by Organizers. Admins have read-only platform visibility. Chief Admins govern KYC and authorize payouts.

PasiPay must remain separate from SomaBridge, retail, fuel, and other products.

## Current architecture

- Next.js App Router, TypeScript, and Tailwind CSS.
- Supabase PostgreSQL, Auth, and Row Level Security.
- Cloudflare Workers through OpenNext.
- Pesapal's live API only for attendee checkout. Live credentials and the registered production IPN are required; development and staging use mocked payments only.
- A mobile-responsive, installable PWA for event browsing, checkout, and saved QR tickets.
- QR ticket check-in restricted to an active Usher assigned to the selected event.
- Manual Organizer payouts after the event and Pesapal settlement; a different active Chief Admin must confirm a payout request.
- 7% PasiPay commission on ticket face value.

Historical migration files, payment records, and legacy-provider records must be retained for auditability. Removed legacy provider callback paths are blocked; do not restore provider integrations through old tables or RPCs.

## Event and ticket workflows

Organizers create draft events, add ticket types, prices and capacities, submit identity KYC, and separately set up a payout destination before activating an event after required manual verification. Suspending an event stops new sales but does not invalidate issued tickets.

Attendees reserve tickets through the web checkout and pay the exact order total through Pesapal. Fulfill an order only after server-side Pesapal status verification matches its tracking ID, merchant reference, exact amount, currency, and successful status. Reservations expire after 15 minutes. Payment and fulfillment operations must be idempotent.

Each paid ticket has a unique server-generated 9-character random ticket code, formatted as `XXX-XXX-XXX` and used as the QR payload. The attendee's order page displays the ticket and provides a print/download option so it can be saved as a PDF or screenshot. Existing longer ticket codes remain accepted so previously downloaded tickets continue to work. Never put the attendee security PIN in a QR code. Do not cache order pages, buyer data, or ticket QR codes in the service worker.

QR scanning atomically marks an active ticket used. A subsequent scan reports it already used. Ushers may check only events assigned to them. API authorization and Supabase RLS must enforce roles and ownership; client-side route hiding is not authorization.

## KYC and payouts

Identity data and payout destinations are encrypted server-side. Identity KYC is submitted and reviewed separately from payout setup; an encrypted, verified payout destination is still required before event activation and payout processing. KYC documents use private storage and Chief Admin-only review access. Manual review records must be auditable. Do not provision third-party payout subaccounts.

An Organizer payout is eligible only after the event has ended, Pesapal settlement and fees have been reconciled, and relevant payments are resolved. Record the Pesapal settlement reference, payout amount, and actual transfer reference. A second active Chief Admin must approve a different Chief Admin's request. Mark the payout complete only after the manual transfer has actually been made and recorded.

## Security and data handling

- Keep service-role keys, provider secrets, and encryption keys server-side and out of source control.
- Treat payment callbacks as untrusted. Verify transaction state with Pesapal before fulfillment.
- Hash attendee security PINs; never log, expose, or return their plaintext through ordinary APIs.
- Check in tickets atomically and fail closed when validation fails.
- Keep KYC files private; do not expose signed file URLs beyond the short review window.
- Keep financial, audit, and historical provider records; do not delete data to make the current UI appear cleaner.
- Never use production attendee, payment, or KYC data for staging tests.

## Deployment and release

Cloudflare Workers/OpenNext is the hosting target. Supabase remains the database and authentication platform. Live checkout remains unavailable until Pesapal live credentials and the registered production IPN are configured; verify database migrations and compliance before processing real payments.

See [the API guide](docs/api-v1.md), [the flow guide](docs/flow.md), and [local Supabase setup](docs/supabase-local-development.md) for implementation and operational details.
