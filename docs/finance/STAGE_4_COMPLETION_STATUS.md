# Stage 4 completion status (2 December 2026)

> **Superseded by the exit audit** `12-stage4-exit-audit-2026-12-02.md` (2 Dec 2026, 13:38 UTC): verdict **NO-GO**. It adds register items 14–18, four confirmed code contradictions, and the restore drill status (not executed).
>
> **Update, 2 Dec 2026 (evening):** the restore drill has now passed (runs 46983762451 and 46985887161, `docs/restore-tests.md`) and this branch is merged into `main` (ddfeb0a). The items below about the drill are closed. See the exit audit §15.

## Recommendation: Stage 4 is **not complete**

The design work is done. Completion needs things that only the founder, providers or counsel can provide:
- the remaining commercial decisions;
- written provider answers;
- legal advice;
- approval of the Stage 5 plan.

Updating documents doesn't change that.

## What Stage 4 has accomplished

| Deliverable | Where |
|---|---|
| A. Stage 3 verification | `01-stage3-verification.md` (re-checked 2 Dec 03:58 UTC) |
| B. Financial model (every money flow in the product, mapped to code) | `02-financial-model.md` |
| C. Currency and asset architecture (NGN, USD, EUR, GBP, USDT per network; minor units; rounding; FX roles) | `03-currency-and-asset-architecture.md` |
| D. Ledger and reconciliation specification | `04-ledger-and-reconciliation.md` |
| E. Provider comparison (Paga, Paystack, Flutterwave, Busha, from official sources) | `05-provider-comparison.md` |
| F. Regulatory assessment and questions for counsel | `06-regulatory-assessment.md` |
| G. Provider-independent payment architecture | `07-payment-architecture.md` |
| H. Provider approval package (questions and drafts, **unsent**) | `08-provider-approval-package.md` |
| I. Stage 5 plan (proposed, **not approved**) | `09-stage5-implementation-plan.md` |
| Founder decisions and their implications | `10-founder-decisions-2026-12-02.md` (DR-001) |
| Decision register | `11-decision-register.md` |

## Founder-approved decisions (provisional business model; not legal or provider approval)

1. **Pay per approved milestone (Model A).** Approval creates a payment obligation. It is not payment, not escrow, and not "funds secured".
2. **The business pays Kintovo's platform fee,** on top of the professional's agreed compensation.
3. **Fee = a configurable percentage of each milestone.** **The rate is not decided.** It is snapshotted when the agreement is accepted (proposed), and provider fees are recorded separately.

## What remains unresolved (founder decisions, `11-decision-register.md`)

**Blocking Stage 5 go-live:**
- the fee rate (item 1);
- who bears provider fees (4);
- payment failure after approval (5);
- disputes after approval (6);
- refunds and chargebacks (7);
- FX treatment for non-NGN (9);
- VAT on the fee (12);
- launch currencies (13).

**Can be built behind configuration, then decided:**
- snapshot timing (1a);
- the rate for amendments (1b);
- rounding (3);
- the creator commission basis (10).

**Deferrable:**
- minimum or maximum fee (2);
- partial payments beyond today's feature (8);
- per-category rates (11).

## Provider confirmations still required (all in `08`; nothing sent, nothing approved)

| Provider | Key open questions |
|---|---|
| Paystack | Marketplace eligibility in writing; a split that settles exactly the milestone amount with the fee on top; fee bearer on splits; split refunds and chargebacks; whether a split can be delayed |
| Flutterwave | Marketplace pre-approval; flat-split behaviour when fees exceed the main share (docs: whole settlement goes to the main account); the 10% rolling reserve; currency matrix (USD, EUR, GBP) |
| Paga | Marketplace use; the sub-account ownership implications; USD cross-border eligibility, fees and FX; USD webhook signature |
| Busha | Status under the CBN Non-Security VA Regulations; approved networks; customer-balance model; idempotency; fees (USDT is deferred anyway) |

## Legal advice still required (`06` §3, questions 1–15)

**Most important:**
- Does Model A with provider split settlement avoid Kintovo needing its own CBN licence?
- Is Kintovo agent, facilitator or principal?
- VAT on the fee (including for foreign businesses);
- terms for non-payment, disputes after approval, refunds and clawbacks, and chargebacks;
- FX rules for foreign-currency inflows;
- AML/KYC duties;
- NDPA data-transfer basis;
- the CBN stablecoin regime (USDT deferred).

## Outstanding financial architecture work (design is done; implementation is Stage 5)

- Expand the schema:
  - `platformFeeBps` snapshot on `AgreementVersion` and obligations;
  - payment status separate from milestone status;
  - minor units and asset codes;
  - payment intent, provider transaction, FX quote and reconciliation tables.
- Replace the approval-time Paga sub-account transfer (wallet model) with the Model A obligation-then-collection flow.
- Change `payment-fees.ts`: today it can deduct fees from the recipient, contrary to decision B. It's unused.
- Add `ON_HOLD_DISPUTE` handling: a dispute on an approved milestone currently changes nothing.

## Items that block Stage 5

1. **Stage 3 (still open, 03:58 UTC):**
   - restore drill never run against production;
   - `/api/health/jobs` not yet verified after the 07:00 and 07:30 UTC runs.
2. **Custom domain:** `kintovo.xyz` pages were in a redirect loop at 03:58 UTC and again at the next check (Vercel Domains redirect apex → www, while the app redirects www → apex). The founder is correcting it. It must be fixed and Google sign-in tested before any payment work goes live.
3. **Job frequency** suitable for payments (Vercel Pro or an external scheduler).
4. The decision-register items marked "Yes".
5. Written provider confirmation for every flow used.
6. Counsel's written advice.
7. Founder approval of the Stage 5 plan.

## Items that can be deferred

- EUR, GBP and USDT (launch NGN-only).
- Per-category fee rates.
- Minimum and maximum fees.
- An off-provider backup copy and separate database roles (Stage 3 owner decisions; recommended before significant volume).

## Recommended next action

1. **Fix the Vercel Domains setting:** `kintovo.xyz` primary, `www` redirects to it. Then test Google sign-in.
2. **After 07:30 UTC,** check `/api/health/jobs`, and run the **Restore drill** workflow.
3. Fill in Kintovo's company details in `08`. Authorise sending the questionnaires to Paystack and Flutterwave first; Paga third.
4. Engage Nigerian payments counsel with `06` §3.
5. Decide register items 4–7, 9, 12 and 13. Build a simple cost model for the fee rate (item 1).
