# PasiPay Modular Architecture & Build Sequence (Updated)

## Corporate & System Context

**PasiPay** is an event-ticketing software product owned and operated by **PasiTechnologies Limited** in Uganda. It is built as a single-vertical product, completely separate from **SomaBridge**. School administration and school-fee payments belong to SomaBridge, not PasiPay.

Use white `#FFFFFF` backgrounds, very light warm gray `#F7F7F5` cards/sections, near-black `#171717` text, dark gray `#5A5A5A` secondary text, orange `#E87524` primary actions, deep orange `#C95712` pressed/hover states, dark green `#187A45` success text, pale green `#EAF5EE` success backgrounds, and light gray `#E4E4E1` borders.

## Main Components

- **PWA Web App (Next.js App Router + TypeScript + Tailwind CSS):** Mobile-first interface for public attendees, organizers, gate ushers, and PasiPay administrators.
- **Backend / API (`/api/v1` Route Handlers):** Enforces role permissions, inventory reservations, Pesapal verification, atomic QR check-ins, KYC gating, and audited manual payouts.
- **Database (Supabase PostgreSQL + Auth + RLS):** Stores profiles, encrypted organizer payout destinations, events, ticket tiers, orders, payment transactions, high-entropy tickets, one-time check-ins, and the financial ledger. Historical provider records are retained for auditability.
- **External APIs:**
  - **Pesapal:** Collects attendee payments into PasiPay's merchant account; the adapter selects the sandbox or live API from the server-only environment setting.
- **Hosting:** Cloudflare Workers via OpenNext. Supabase remains the database/auth provider.

## Pages by Role

| Area | Pages | Purpose |
|---|---|---|
| **Public** | Landing (`/`), events (`/events`), event details (`/events/[eventId]`), attendee checkout (`/checkout/[eventId]`), My Tickets (`/my-tickets`), Profile (`/profile`), order status (`/order/[reference]`), help (`/help`) | Browse events, purchase tickets as a signed-in Attendee, access owned ticket orders, and view help/refund policies |
| **Account** | Sign in, role-based sign up, forgot password, mandatory password change | Attendees and Organizers sign up directly; Ushers register with an Organizer ID and remain pending until approved; Admins are provisioned through controlled invitations |
| **Organizer** | Overview, events list, create/edit event, tickets, transactions, ushers, KYC & payout settings (`/organizer/payout-settings`) | Submit identity KYC, set up a payout destination separately before activation, manage ushers, and track post-event payout status |
| **Gate Staff (Usher)** | Ticket check (`/usher`), checked-in records (`/usher/events/[eventId]/check-ins`) | Scan QR codes and atomically mark assigned-event tickets used |
| **Admin & Chief Admin** | Platform overview, organizers & KYC queue, events, transactions/disputes, tickets, notifications, audit logs, admin management, payouts | Read-only platform oversight, KYC governance, and two-person payout authorization |

## Shared Backend Flow

```text
Organizer Identity KYC ──> KYC Review ──┐
                                        ├──> Event Activation
Separate Payout Setup ──> Destination Review ─┘
Attendee account ──> Pesapal Checkout ──> Verified Payment ──> Owned Tickets + QR
Usher QR Scan ──> Assigned-usher check ──> Atomic ticket check-in
Pesapal settlement ──> Chief Admin request ──> Second Chief Admin approval
                    ──> External Organizer transfer ──> Recorded reference
```

## Recommended Page-by-Page Build Order

1. Implement Pesapal hosted checkout and server-side reconciliation.
2. Provide mobile-friendly event discovery, checkout, and printable/downloadable QR tickets.
3. Enforce QR check-in authorization and one-time ticket consumption in Supabase.
4. Reconcile Pesapal settlement and implement two-person post-event payouts.
5. Deploy through Cloudflare Workers/OpenNext and configure scheduled operations.
6. Keep production blocked until provider onboarding, secrets, migrations, compliance, and explicit launch sign-off are complete.
