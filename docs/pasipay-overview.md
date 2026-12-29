# PasiPay Overview

PasiPay is an Uganda-focused event-ticketing product operated by PasiTechnologies Limited. Attendees create accounts to purchase tickets and access their ticket orders. Organizers manage events and payout details; Ushers request access using an Organizer ID and can check tickets only after that Organizer approves them.

## Current architecture

- **Web application:** Next.js App Router, TypeScript, and Tailwind CSS.
- **Database and identity:** Supabase PostgreSQL, Auth, and Row Level Security.
- **Hosting:** Cloudflare Workers through OpenNext.
- **Payments:** Pesapal live API only; use mocked payment responses for development and staging.
- **Ticket delivery and entry:** Ticket details and QR codes are available on the order page for download/printing or screenshots. QR check-in is restricted to assigned Ushers.
- **Attendee PWA:** Installable and responsive; the service worker caches only static files and an offline shell. Install and update prompts are modal, mutually exclusive, and snoozed for 10 minutes after dismissal. Signed-in profile, My Tickets, and previously opened ticket QR details are saved in device-local storage for offline viewing and cleared on sign-out or account switch. These saved copies may be stale and do not confirm live payment or check-in status.
- **Organizer payouts:** PasiPay receives Pesapal settlement, then records manual Organizer payouts after the event. A second active Chief Admin must authorize each payout.
- **Platform commission:** 7% of ticket face value.

Legacy Flutterwave, Africa's Talking, and SMS runtime integrations have been removed. Historical database migrations, payment records, and legacy-provider records are retained; legacy provider endpoints are blocked.

## Operational prerequisites

Before enabling live payments or production use, configure and verify Pesapal merchant/IPN onboarding, Supabase secrets, Cloudflare environment bindings, KYC encryption, and the production launch checklist. Never use production data for staging tests.

See [API v1](./api-v1.md), [the event and payment flow](./flow.md), and [local Supabase development](./supabase-local-development.md) for current implementation guidance.
