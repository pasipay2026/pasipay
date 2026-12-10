# PasiPay Concept & Architecture Analysis (Updated)

## Updated concept

**PasiPay** is exclusively an event-ticketing software product built under **PasiTechnologies Limited**. School administration and school-fee payments belong to the separate **SomaBridge** product and are not part of PasiPay. PasiPay supports web checkout and two-way SMS ticketing/gate checks (usable without mobile data on basic phones), powered by **Next.js**, **Supabase**, **Vercel**, **Africa’s Talking** (SMS), and **Flutterwave v3 Subaccounts** (T+1 direct split payment settlement).

## Visual direction

Use white `#FFFFFF` for the main background, very light warm gray `#F7F7F5` for sections/cards, near-black `#171717` for text and headings, dark gray `#5A5A5A` for secondary text, orange `#E87524` for primary actions, deep orange `#C95712` for hover/pressed states, dark green `#187A45` for success, pale green `#EAF5EE` for success backgrounds, and light gray `#E4E4E1` for borders. Orange is reserved for primary actions; green is reserved for confirmed success states.

## Key Architecture & Compliance Decisions

**1. Parent Company Umbrella (`PasiTechnologies Limited`):**
- Incorporating **PasiTechnologies Limited** at URSB and obtaining one corporate TIN at URA provides a single corporate/IP foundation while keeping **PasiPay** and **SomaBridge** strictly ring-fenced in codebase, database, bank accounts, and ledgers.

**2. Non-Custodial Software Layer via Flutterwave Split Payments (Scenario B):**
- Pesapal API 3.0 was evaluated and dropped because it settles 100% into a single merchant account without native multi-party splits.
- PasiPay adopts **Flutterwave v3 Subaccounts (`POST /v3/subaccounts`)** with **automatic T+1 direct split settlement**: Flutterwave collects buyer payments, splits PasiPay's commission from the organizer's share, and settles directly to each party's verified destination within 24 hours (business days).
- Because organizer proceeds never pass through PasiTechnologies' bank account, PasiPay stays in the software/disclosed-agent lane under Flutterwave's Bank of Uganda Payment Systems Operator (PSO) license.

**3. URA Disclosed Agency Tax Protection:**
- Checkout pages, digital tickets/receipts, and EFRIS tax invoices must explicitly identify **PasiTechnologies Limited** as a **disclosed commercial agent** and display the **Organizer's legal name** as the ticket seller. This ensures URA taxes PasiTechnologies strictly on its agency commission rather than 100% gross ticket proceeds.
- Financial and audit records must be retained in English for at least 5 years under the Tax Procedures Code Act.

**4. KYC & Dispute Guardrails for T+1 Splits:**
- Because Flutterwave cannot claw back T+1 split payouts once settled, PasiPay gates payout activation behind mandatory Organizer KYC verification (National ID/Passport or Certificate of Incorporation + URA TIN + name-matched payout account), enforces refund indemnity and cross-event offset clauses in Organizer terms, and listens to Flutterwave dispute webhooks (`charge.dispute.create`, `charge.dispute.lost`, `refund.completed`).

**5. Product & Technical Caveats:**
- **Connectivity:** Describe SMS ticketing as *working without mobile data on the user's phone*, not "fully offline," as it requires cellular network coverage and live backend availability.
- **PDPO Registration:** PasiTechnologies Limited must register with Uganda's Personal Data Protection Office (UGX 100,000/year) and declare both PasiPay and SomaBridge data flows.
- **Scope Boundary:** PasiPay handles event ticketing only. School administration and school-fee payments are owned by SomaBridge; neither they nor fuel, retail, e-commerce, or other verticals belong in PasiPay.

## Provider Status and Production Gate

Flutterwave marketplace onboarding and supported Ugandan bank/Mobile Money payout destinations, along with Africa’s Talking shared-shortcode configuration, are documented as confirmed in [PASIPAY_PROVIDER_AND_KYC_SPEC.md](./PASIPAY_PROVIDER_AND_KYC_SPEC.md). Fee-bearer and PIN-handling decisions are recorded in [SPEC.md](../SPEC.md).

The application remains sandbox-only. Provider onboarding approval is not authorization to process live transactions; production credentials, compliance checks, and explicit launch sign-off are required before changing that mode.
