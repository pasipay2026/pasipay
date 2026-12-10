# PasiPay — AI and Development Context

This file contains persistent project rules for AI agents and contributors. Read it together with `SPEC.md` before making product or code changes. If an instruction conflicts with a more specific user request, follow the user’s latest explicit direction unless it would violate a higher-priority safety or security requirement.

## 1. Project overview

PasiPay is an Uganda-focused event-ticketing software product developed and operated by **PasiTechnologies Limited**. Public attendees can browse and buy tickets without signing up. Signed-up users become Organizers by default. Organizers create and manage events, complete KYC verification to activate split payouts, and register Ushers; Ushers check tickets online or by SMS; Admins have read-only platform visibility; the Chief Admin manages Admin accounts and KYC/payout governance.

PasiPay is exclusively an event-ticketing product. School administration and school-fee payments belong to SomaBridge and must not be added to PasiPay. Other products and verticals (including retail, fuel, and e-commerce) must also remain separate in code, database, and accounting.

PasiPay operates strictly as a **software platform and disclosed commercial agent** using **Flutterwave (v3 Subaccounts)** for automatic T+1 split payment settlement and **Africa’s Talking** for SMS. PasiTechnologies Limited does not hold customer or organizer funds.

“Offline” means SMS can be used without mobile data on the phone; SMS checking still depends on cellular service and PasiPay’s backend being reachable.

The product and role details in `SPEC.md` are the current design reference. If implementation reveals a contradiction or a missing decision, stop before making an irreversible product assumption: explain the conflict and ask for the minimum clarification needed.

## 2. Technology choices

Use the following stack unless the user explicitly changes it or the existing repository establishes a compatible convention that should be preserved:

- **Next.js App Router** with **TypeScript** for the web application and server-side route handlers.
- **Tailwind CSS** for component styling and responsive layouts.
- **Supabase** for PostgreSQL, authentication, and Row Level Security (RLS).
- **Vercel** for hosting and deployment.
- **Flutterwave (v3 Subaccounts / Split Payments)** for UGX payment collection and automatic T+1 direct split settlement. Marketplace approval and supported Ugandan bank/Mobile Money destinations are documented as confirmed in `docs/PASIPAY_PROVIDER_AND_KYC_SPEC.md`.
- **Africa’s Talking** for SMS APIs and related messaging services. The shared shortcode, sender ID, and pricing are documented as confirmed in `docs/PASIPAY_PROVIDER_AND_KYC_SPEC.md`.
- **Current release mode:** Payment and SMS integrations remain sandbox-only. Provider onboarding approval does not authorize live transactions; production credentials and explicit compliance/launch sign-off are still required.
- **Lucide React** for interface icons. Use its consistent outline/line icon style, normally at Lucide’s standard stroke weight. Do not mix icon libraries, use emoji as interface icons, or draw ad hoc icon glyphs.

Do not expose Supabase service-role credentials, Flutterwave secret keys/webhook hashes, or Africa's Talking secrets in browser code. Keep business rules in typed server-side modules or database functions rather than duplicating them in page components.

## 3. Page-by-page development rule

The product is to be designed and built **one page at a time**.

- Implement only the page or screen explicitly requested in the current task.
- Do not build neighboring pages, whole dashboards, extra routes, or unrequested features “for completeness.”
- Do not interpret a project overview, architecture, mockup, or prompt as permission to start implementation.
- Reuse established components and styles where available. Avoid broad refactors while working on one page.
- Before changing shared components or behavior that affects other pages, explain the impact and keep the change as small as possible.
- Build shared foundations only when specifically requested or when necessary for the requested page; describe that dependency clearly.
- Never implement real payment, split-settlement, or SMS-provider behavior using invented credentials, unsupported assumptions, or fake production integrations.

Suggested MVP delivery sequence, not blanket authorization to build all of it:

1. Organizer event setup page (`/organizer/events/new`).
2. Organizer event list/details and KYC payout subaccount setup needed to use that setup.
3. Public event browsing and guest checkout pages (with disclosed Organizer seller identity).
4. Usher ticket-check page.
5. Organizer sales, ticket, usher, and split-settlement tracking pages.
6. Admin and Chief Admin operations pages (including KYC approval queue and dispute notifications).
7. Keep provider integrations in sandbox until production credentials, compliance checks, and explicit live-launch approval are complete.

## 4. Mock data before database connection

When a page is requested before its Supabase tables, policies, or API are ready:

- Use small, realistic, typed mock data so the page can be designed and reviewed independently.
- Keep fixtures in a clearly named mock or fixture module, separate from production service code.
- Label simulated behavior as a prototype where a user could otherwise mistake it for a real payment, ticket, SMS, or saved record.
- Keep the UI’s data interface compatible with a later Supabase-backed implementation; do not couple components directly to one hard-coded fixture.
- Do not simulate a successful payment, split settlement, check-in, or persistent save as if it actually happened.
- Replace mock data with real data only when the user requests the relevant integration and its requirements are known.

## 5. Required UI states

Every data-driven page or major data section must account for all four states:

1. **Loading:** show a calm skeleton, spinner, or progress treatment; preserve layout where possible and prevent duplicate submissions.
2. **Empty:** explain what is absent and provide the next useful action when the user has permission to take it. Do not show an empty blank panel.
3. **Success:** show the retrieved or saved data and give clear confirmation for completed user actions.
4. **Error:** explain what failed in plain language, preserve safe user-entered data where possible, and provide a retry or recovery action. Never show raw stack traces, secrets, or provider payloads.

Use these states deliberately for initial loads, refreshes, form submissions, and provider/API results. Do not represent an error as an empty state or a pending operation as success.

## 6. Visual and interaction rules

- Use **white as the main background, near-black for text, orange for primary actions, and green for success states**. This gives the app clear contrast and keeps green available for meaningful status feedback.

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

- Use orange sparingly for the main action on a screen, such as **Create event**, **Continue**, or **Activate event**.
- Keep ordinary text black or gray, and use green for success feedback rather than general decoration.
- Aim for a classic, modern, clean, easy-to-use interface. Keep layouts calm, readable, and uncluttered.
- Design mobile-first and adapt to tablet and desktop. Use touch-friendly targets, visible keyboard focus, labels, helper text, and accessible validation.
- Use semantic HTML and accessible names for icon-only controls. Include keyboard access and screen-reader feedback for dialogs, errors, and status updates.
- Use **Tailwind utility classes** for component styling. **Do not use inline CSS**, `style={{...}}`, or per-element style attributes. Put shared design tokens and unavoidable global rules in the existing global stylesheet/configuration. Do not create one-off CSS files to bypass this rule.
- Prefer shared, composable UI components for repeated controls, but do not create an abstraction for a single trivial use without a clear need.
- Use Lucide React icons only, with consistent sizing and stroke. Do not use emoji, Unicode symbols, or decorative icons as substitutes for labels.
- Respect reduced-motion preferences. Avoid animation that delays or obscures core tasks.

## 7. PWA expectations

- Make requested pages responsive and installable within the existing PWA setup.
- Do not cache authenticated, financial, KYC, ticket-code, security-code, or admin data for offline access.
- Do not claim that an operation succeeded offline unless it has a real, safe queue/sync design and the UI makes its pending state clear.
- Do not add a service worker, manifest behavior, push notifications, or offline mutation queue unless requested or already established by the project.

## 8. Security and data rules

- Enforce role and ownership checks on the server and with Supabase RLS. Client-side route hiding is not authorization.
- Public signup always assigns the Organizer role on the server. Never accept a requested role from an untrusted client.
- Gate live Flutterwave split-payout activation behind Organizer KYC verification and name-matched payout destination checks.
- Display the Organizer's legal name as disclosed seller on checkout and ticket receipts so PasiTechnologies Limited maintains disclosed-agent tax treatment under URA rules.
- Restrict Ushers to assigned events and ticket checking. Do not expose buyer lists or organizer financial information to Ushers.
- Admins are read-only for events, tickets, check-ins, and usher assignments. Chief Admin privileges are limited to the actions defined in `SPEC.md`.
- Generate ticket IDs server-side with adequate randomness; enforce uniqueness in the database. Ticket checks must be atomic and one-time.
- Store attendee security codes only as secure hashes; never log, display, or return the raw code through ordinary APIs. Do not implement the currently unresolved usher/security-code disclosure behavior without clarification.
- Treat Flutterwave and Africa’s Talking callbacks as untrusted until authenticated (`verif-hash` / provider signature) and verified. Make retryable operations idempotent.
- Minimize personal data in pages, logs, analytics, mock data, and error messages. Never commit secrets, real phone numbers, KYC documents, or live customer/payment data.
- Preserve financial/audit records for at least 5 years per URA Tax Procedures Code Act rules; do not silently rewrite or delete records to make a screen appear correct.

## 9. Tests and verification

- **Never delete, skip, weaken, bypass, or rewrite test assertions merely to make tests pass.** Do not reduce expected values, loosen matchers, mock away the behavior under test, alter coverage thresholds, or change test configuration to hide a failure.
- If an existing test fails, inspect the implementation and test intent. Fix the product code when it is wrong. If a test is demonstrably incorrect or obsolete, explain why and ask before changing the test or assertion.
- Preserve existing test conventions and coverage. Add tests only when the user asks for tests or when a task explicitly includes test work.
- Do not run tests unless the user asks to test or verify. When verification is requested, report what was run and any failures accurately.
- Do not claim a page or flow is verified when it was not run or inspected.

## 10. Proposed folder structure

The source tree uses a root-level `app/` directory and keeps shared modules beside it. Preserve this separation and add only the folders needed for the currently requested page.

```text
pasipay/
├── public/
│   ├── icons/
│   └── images/
├── app/
│   ├── page.tsx
│   ├── (public)/
│   ├── (auth)/
│   ├── (organizer)/
│   ├── (usher)/
│   ├── (admin)/
│   ├── (chief-admin)/
│   ├── api/v1/
│   ├── globals.css
│   └── layout.tsx
├── components/
│   └── layout/
├── features/
│   ├── auth/
│   ├── events/
│   ├── tickets/
│   ├── check-ins/
│   ├── payments/
│   └── admin/
├── lib/
├── mocks/
├── services/
│   ├── sms/
│   └── payments/
├── types/
├── supabase/
│   ├── migrations/
│   └── seed.sql
├── tests/
│   ├── unit/
│   └── e2e/
├── docs/
├── CONTEXT.md
├── SPEC.md
└── package.json
```

Notes:

- Next.js route groups such as `(organizer)` are organizational; URLs still come from the folders inside them.
- Keep route pages thin. Put page-specific UI and logic in the relevant `features/` module; put genuinely reusable primitives in `components/`.
- Keep `features/` outside `app/`: feature modules use `page.tsx` filenames, which Next.js treats as routable when placed inside the App Router tree.
- Keep provider adapters (Flutterwave, Africa's Talking) behind `services/` interfaces so the UI does not depend on provider-specific payloads.
- Keep Supabase migrations and seed/mock data clearly separated. Never put production secrets or real personal data in `seed.sql`.
- Do not create every listed feature folder upfront. Create only what the requested work needs.

## 11. Development workflow for each page

For a page-specific task:

1. Read this file, `SPEC.md`, relevant existing code, and repository-specific instructions.
2. Confirm the requested page and identify its role, data source, and key actions.
3. Use typed mock data if the backend connection is not ready.
4. Implement only that page and the smallest necessary shared pieces.
5. Include loading, empty, success, and error states.
6. Preserve existing test assertions and existing conventions. Do not run tests unless requested.
7. Summarize what changed, which states/interactions are covered, assumptions, and any items needing a product decision.

## 12. Out-of-scope until explicitly requested

- Building the whole application or multiple pages in one task.
- Adding real payment, split-settlement, or SMS integration before provider details and authorization are confirmed.
- Changing roles, fees, ticket replacement policy, check-in security rules, or admin permissions in contradiction to `SPEC.md`.
- Adding school administration or school-fee payments to PasiPay; those belong to SomaBridge.
- Adding other PasiTechnologies products or verticals beyond event ticketing into PasiPay.
- Changing tests or test assertions to make a failing implementation appear successful.
