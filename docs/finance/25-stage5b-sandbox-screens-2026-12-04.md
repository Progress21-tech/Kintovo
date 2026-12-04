# Stage 5B: sandbox screens for verification, payments and finance review (4 December 2026)

**Status:** built on branch `stage5b-sandbox-screens` for founder review.

**Scope:** the product screens for the Paystack and Prembly sandbox services built in `24`, plus scheduling of the provider-webhook retry and collection reconciliation.

**Not live:**
- **Hidden in production.** Every screen and navigation link shows only when a sandbox flag is on *and* the deployment is not production (`sandboxFeatures()`). In production, the pages say "Not available yet", the links are hidden, and the services refuse to run (`24` §4).
- **No escrow.** Pay-after-approval collection only.
- **No changes to the model or the rate.** `payment_model` and the commission rate are unchanged.

## 1. Screens

| Screen | Who | What it does |
|---|---|---|
| **Financial verification** `/workspace/verification` | Professionals, creators, business members (link under Account) | **Identity:** BVN or NIN with an explicit consent checkbox ("Kintovo doesn't store the number"); status in plain language for every reason code; check history; then the face check. **Payout bank account** (professionals and creators): bank list from Paystack, 10-digit NUBAN, name check against the verified identity; shows only the bank, last four digits and account name. **Business verification** (owners and admins of each organisation): CAC registration type and number. |
| **Payments** `/workspace/payments` (new section) | Business members | **Milestone payments:** each approved milestone shows the milestone (paid to the professional in full), Kintovo's fee with the rate agreed at acceptance, VAT and charges (when any), and the total. A **Pay** button (owners, admins and members allowed to approve spend) goes to Paystack's hosted checkout. There are also "Continue to payment" and "Check payment status" buttons. Labelled "This is not escrow". |
| **Payment return** `/workspace/payments/return` | Business members | Where Paystack sends the business back. The result shown is Paystack's verify answer for an attempt belonging to the user's organisation, never the query string. Outcomes: received, in progress, on hold (mismatch), or didn't go through. |
| **Milestone collections** `/workspace/operations/collections` | Finance and Admin | Totals; every payment attempt with the professional's share, the platform share and Paystack's fee; "Check with Paystack"; refunds (amount in naira, or empty for the rest, with a reason) with a per-form idempotency key so that a double submit can't refund twice; refund status checks; "Reconcile the last 7 days" and the latest reconciliation differences. |
| **Verification review** `/workspace/operations/verification` | Admin | The queue of verifications the automatic checks couldn't decide, with the reason in plain language, the check history (type, outcome, confidence or risk level) and a decision form (verify, reopen, restrict or reject) with a required reason. The decision is recorded in the check history and the audit log. No identity data exists to show. |

**The face check (liveness):** Prembly's hosted widget can't be launched from the page yet. Its loader and configuration identifier are among the questions in `24` §6 (Prembly question 4). Until then, the page explains the step and lets **sandbox testers** confirm a session by its ID. The server verifies the session with Prembly and checks that it belongs to the signed-in person.

## 2. Scheduling

The existing outbox job (`/api/jobs/outbox`, Vercel Cron) now also:
- retries provider webhooks that failed or were interrupted (`retryFailedProviderEvents`);
- reconciles the last two days of Paystack collections (`reconcileCollections`).

Both steps are **skipped unless the sandbox is on**, so they do nothing in production. A failure marks the run `partial` without stopping the other steps.

## 3. Files

| File | Change |
|---|---|
| `app/workspace/verification/page.tsx`, `actions.ts` | New |
| `app/workspace/payments/page.tsx` (section), `actions.ts`, `return/page.tsx` | New section and new files |
| `app/workspace/operations/collections/page.tsx`, `actions.ts` | New |
| `app/workspace/operations/verification/page.tsx`, `actions.ts` | New |
| `src/components/WorkspaceNav.tsx`, `app/workspace/layout.tsx` | Links shown only when the sandbox is on |
| `src/server/finance/sandbox.ts` | `sandboxFeatures()` (always off in production) and `formatNaira()` (exact, from kobo) |
| `src/server/finance/paystack.ts`, `payment-processor.ts` | `listBanks()` (`GET /bank`, cached for six hours) |
| `app/api/jobs/outbox/route.ts` | Two scheduled steps |
| `src/server/finance.test.ts` | Pure tests for `sandboxFeatures` and `formatNaira` |
| `scripts/e2e-browser-finance-sandbox.mjs` | Browser check (page rendering only, no provider calls) |

**No database migration.**

## 4. Safety

- **Server-side checks:** each action checks the sandbox flag again and the user's rights: staff roles for the finance and review pages; owner, admin or spend approver to pay; owner or admin for business verification. Failures are shown with `actionError` in plain language.
- **No identity data stored:** no identity number, account number or provider response is stored or shown. Forms use `autocomplete="off"` for those fields.
- **Payment results:** the return page and status checks never trust the redirect. They confirm with Paystack.
- **Refunds:** each refund form carries a fresh idempotency key, and the service caps refunds at what was collected (`24`).

## 5. Verification

Run on 4 December 2026 against the local database and a local production build:

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `eslint .` | 0 errors; 10 warnings, the same pre-existing ones (none in changed files) |
| `check-migrations.mjs main` | Passed (18 migrations; none added) |
| `npm test` | **158 tests, 158 passed, 0 failed** (156 before, plus 2 pure tests for `sandboxFeatures` and `formatNaira`) |
| `next build` | Succeeded; all five new pages compiled |
| Browser check, sandbox mode (`scripts/e2e-browser-finance-sandbox.mjs`) | **16/16 passed**: links shown by role; identity form with consent; bank account waits for identity; CAC form for owners; Milestone payments section labelled "not escrow"; staff pages open for finance and admin; non-staff refused; no HTTP 5xx; **no Paystack or Prembly request** from the browser, and **0 provider calls** from the server (call log) |
| Browser check, production-like mode with the sandbox flags **on** | **7/7 passed**: no links, "Not available yet", no payments section, collections page says sandbox is off, no 5xx, no provider requests; the Paystack webhook returns 404 |

## 6. Still needed before live use

These are unchanged from `24` §7:
- live contracts, DPAs and onboarding;
- the approved KYC policy;
- the provider answers, including the Prembly widget set-up for the in-page face check;
- payout confirmation;
- a separate founder decision to enable `payment_model` and set the commission rate (DR-003).
