# PasiPay Phase 1: Event Ticketing Flow

## Project context

PasiPay is a Ugandan event-ticketing software product developed and operated by **PasiTechnologies Limited**. Attendees create accounts, browse events, and purchase tickets on the web through Pesapal. After verified payment, ticket orders are linked to the attendee account and tickets with QR codes are available to save from the order page and My Tickets. Organizers complete KYC and are paid manually after the event and Pesapal settlement. Ushers register with an Organizer ID; the Organizer approves them for selected active events from Settings.

Use white `#FFFFFF` for the main background, very light warm gray `#F7F7F5` for cards/sections, near-black `#171717` for text/headings, dark gray `#5A5A5A` for secondary text, orange `#E87524` with white text for primary actions, deep orange `#C95712` for hover/pressed states, dark green `#187A45` for success, pale green `#EAF5EE` for success backgrounds, and light gray `#E4E4E1` for borders. Use orange sparingly and keep green for confirmed success feedback.

The Pesapal adapter uses the live API exclusively in every environment. Use mocked payment responses in development and staging; real checkout requests may move real funds. Supabase remains the data/auth platform and hosting targets Cloudflare Workers/OpenNext. Live checkout requires live credentials and a registered production IPN URL. Legacy provider routes are blocked.

## Agreed high-level flow

1. **Organizer completes identity KYC** and submits required identity documents for Chief Admin review.
2. **Organizer sets up a payout destination separately** using a bank account, PayPal email, or Mobile Money. A Chief Admin reviews and approves it separately from KYC. Event activation requires both verified KYC and approved payout details.
3. **Attendee checks out online** while signed in and receives a Pesapal hosted checkout link. The reservation is linked to the attendee account. The server verifies payment status, merchant reference, amount, and currency before issuing tickets.
4. **Tickets are issued** after verified payment. Each ticket has a QR code available from the order page and My Tickets. Attendees can download/print tickets as PDF or take screenshots before the event.
5. **Usher checks the ticket.** Check-in opens at midnight on the event date in Kampala time. Earlier attempts return a friendly message without ticket details or consuming the ticket; from event day, server/database authorization confirms the usher's active assignment and atomically marks a valid ticket used.
6. **After the event ends, the Organizer can request payout processing.** Chief Admin reconciles Pesapal settlement, requests the payout, and a different active Chief Admin approves it. The actual bank/Mobile Money transfer is then performed externally and its reference is recorded.
7. **Refund requests** are Pesapal provider requests, not completed refunds until provider status confirms them. Ledger and audit records must reflect verified settlement and completed payout states only.

## How to work on this project

- The user has approved implementing account-based ticket ownership and role-specific Attendee, Organizer, and Usher flows across the UI, API, database, and tests.
- Keep changes limited to those account/ticket flows and their directly connected navigation and documentation.

## Provider approval and release mode

Pesapal live credentials/onboarding, database migration application, and explicit launch approval are prerequisites for production. Configure live credentials and a production IPN before enabling checkout; all callbacks use the live provider.

## Immediate next step

Complete provider onboarding and secret configuration, apply and validate database migrations, configure Cloudflare scheduled jobs, and run production readiness checks before enabling live checkout.
