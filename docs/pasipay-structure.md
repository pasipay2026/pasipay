# PasiPay Modular Architecture & Build Sequence (Updated)

## Corporate & System Context

**PasiPay** is an event-ticketing software product owned and operated by **PasiTechnologies Limited** in Uganda. It is built as a single-vertical product, completely separate from **SomaBridge**. School administration and school-fee payments belong to SomaBridge, not PasiPay.

Use white `#FFFFFF` backgrounds, very light warm gray `#F7F7F5` cards/sections, near-black `#171717` text, dark gray `#5A5A5A` secondary text, orange `#E87524` primary actions, deep orange `#C95712` pressed/hover states, dark green `#187A45` success text, pale green `#EAF5EE` success backgrounds, and light gray `#E4E4E1` borders.

## Main Components

- **PWA Web App (Next.js App Router + TypeScript + Tailwind CSS):** Mobile-first interface for public attendees, organizers, gate ushers, and PasiPay administrators.
- **Backend / API (`/api/v1` Route Handlers):** Enforces role permissions, inventory reservations, atomic one-time ticket check-ins, KYC gating, and authenticated webhooks.
- **Database (Supabase PostgreSQL + Auth + RLS):** Stores profiles, organizer KYC/Flutterwave subaccounts, events, ticket tiers, orders, payment transactions, high-entropy tickets, append-only check-ins, and a 5-year disclosed-agency financial ledger.
- **External APIs:**
  - **Flutterwave (v3 Subaccounts):** Collects UGX payments and executes automatic T+1 direct split settlements to verified organizers while routing agency commission to PasiTechnologies Limited.
  - **Africa’s Talking:** Handles two-way SMS ticket requests, confirmations, `LOST-TICKET` replacements, and SMS gate checks.

## Pages by Role

| Area | Pages | Purpose |
|---|---|---|
| **Public** | Landing (`/`), events (`/events`), event details (`/events/[eventId]`), guest checkout (`/checkout/[eventId]`), order status (`/order/[reference]`), help (`/help`) | Browse events (with disclosed Organizer legal name), purchase tickets without signup, and view help/refund policies |
| **Account** | Sign in, sign up (defaults to Organizer), forgot password, mandatory Usher password change | Secure authentication and role assignment |
| **Organizer** | Overview, events list, create/edit event, tickets, transactions/splits, ushers, KYC & payout settings (`/organizer/payout-settings`), settings | Set up events, verify KYC/Flutterwave subaccount, manage ushers, and track T+1 split settlements |
| **Gate Staff (Usher)** | Ticket check (`/usher`), checked-in records (`/usher/events/[eventId]/check-ins`) | Atomically validate and mark tickets used online or via SMS |
| **Admin & Chief Admin** | Platform overview, organizers & KYC queue, events, transactions/disputes, tickets, notifications, audit logs, admin management | Read-only platform oversight, KYC approval governance, and dispute monitoring |

## Shared Backend Flow

```text
Organizer Setup & KYC ──> API ──> Database + Flutterwave Subaccount (RS_...)
                                      ▲
Buyer Web / SMS ──> API ──> Flutterwave Split Checkout (Subaccount + PasiPay Fee)
                      │               │
                      └── Ticket/SMS <── Verified Webhook (charge.completed)
                                              │
                                              ├──> T+1 Direct Split to Organizer
                                              └──> Commission to PasiTechnologies

Usher Check (Web/SMS) ──> API ──> Atomically Mark Ticket Used ──> Result
```

## Recommended Page-by-Page Build Order

1. **Build the Organizer Event Setup page (`/organizer/events/new`)** first using typed mock data.
2. **Add authentication and Organizer event list/details + KYC payout setup (`/organizer/payout-settings`)** so events and subaccount onboarding can be reviewed.
3. **Build public event browsing and guest checkout (`/events`, `/checkout/[eventId]`)** with disclosed Organizer seller details.
4. **Build the Usher ticket-check page (`/usher`)** with atomic one-time check-in logic.
5. **Connect Supabase database, RLS policies, and append-only ledger.**
6. **Keep Flutterwave and Africa’s Talking integrations sandbox-only.** Their onboarding and routing approvals are documented as confirmed; production credentials and live processing still require separate compliance and launch sign-off.
7. **Build Admin & Chief Admin oversight, KYC approval queue, and audit log pages** before live pilot launch.
