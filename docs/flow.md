# PasiPay Phase 1: Event Ticketing Flow

## Project context

PasiPay is a Ugandan event-ticketing software product developed and operated by **PasiTechnologies Limited**. Attendees can request and receive tickets via web or SMS, including when they do not have mobile data on their phones. Organizers set up events and complete KYC verification to receive direct split settlements, and ushers check tickets at the gate.

Use white `#FFFFFF` for the main background, very light warm gray `#F7F7F5` for cards/sections, near-black `#171717` for text/headings, dark gray `#5A5A5A` for secondary text, orange `#E87524` with white text for primary actions, deep orange `#C95712` for hover/pressed states, dark green `#187A45` for success, pale green `#EAF5EE` for success backgrounds, and light gray `#E4E4E1` for borders. Use orange sparingly and keep green for confirmed success feedback.

The SMS experience works without mobile data on the attendee’s phone, but it still depends on cellular service and the PasiPay backend being reachable. Do not describe it as fully offline.

## Agreed high-level flow

1. **Organizer sets up an event & KYC payout account**
   - Enter event name and basic details.
   - Create ticket types with prices (in UGX) and available capacity.
   - Complete KYC verification and payout destination details so PasiPay can register a Flutterwave subaccount (`POST /v3/subaccounts`).
   - Review and activate the event.

2. **Buyer requests a ticket (Web or SMS)**
   - Checkout and SMS confirmations clearly disclose the **Organizer's legal name** as seller and **PasiPay (a product of PasiTechnologies Limited)** as disclosed collection agent.
   - Buyer selects event and ticket tier/quantity.
   - Keep SMS messages short and clear for basic phones.

3. **Buyer pays via Flutterwave Split Checkout**
   - Payment is initialized via Flutterwave with the Organizer's `subaccount_id` and PasiPay's platform commission split.
   - Flutterwave settles the Organizer's net share directly to their verified account on a **T+1 business-day** schedule, while PasiPay's commission settles to PasiTechnologies Limited. PasiPay never holds third-party organizer funds.
   - Explain the payment step clearly and handle failed, expired, or disputed transactions idempotently.

4. **Ticket is issued**
   - Issue a ticket only after Flutterwave's authenticated webhook (`charge.completed`) and API verification confirm payment.
   - Send the buyer a unique high-entropy ticket code and concise event details (including disclosed Organizer name) by SMS.
   - Provide a way to request a replacement (`LOST-TICKET`) if the message is lost.

5. **Usher checks the ticket**
   - Usher submits the ticket code via web or SMS.
   - Return a clear result: valid, already used, or not found.
   - A successful check-in must atomically mark the ticket as used so it cannot be accepted twice.

6. **Handle exceptions & disputes**
   - Define clear responses for payment failure, timeout, duplicate payment webhook, chargeback/dispute webhooks (`charge.dispute.create`), lost ticket, and refund requests.
   - Maintain a 5-year append-only audit and financial ledger separating Organizer pass-through proceeds from PasiTechnologies agency commission.

## How to work on this project

- Build the product **one page at a time**.
- Do not build the whole application or start implementing this flow automatically.
- When asked to design or build a page, work only on that specific page.
- The planned first page is the organizer’s event setup page (`/organizer/events/new`), built with typed mock data until backend/provider connections are explicitly requested.
- Do not add unrequested pages, routes, APIs, database tables, or integrations.

## Provider approval and release mode

Provider onboarding, supported Flutterwave payout destinations, and Africa’s Talking shared-shortcode configuration are documented as confirmed in [PASIPAY_PROVIDER_AND_KYC_SPEC.md](./PASIPAY_PROVIDER_AND_KYC_SPEC.md). The current application still runs payment and SMS flows in sandbox mode. Do not enable live transactions until production credentials, compliance checks, and explicit launch sign-off are complete.

## Immediate next step

Build the **Organizer Event Setup page** (`/organizer/events/new`) using typed mock data when explicitly requested by the user.
