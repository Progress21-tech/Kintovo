# Stage 4 exit audit and Stage 5 readiness (2 December 2026, 13:38 UTC)

Audit only. No code, provider, production or legal action was taken.

## 1. Executive assessment

**Verdict: NO-GO.** Stage 4 isn't complete, and Stage 5 payment integration shouldn't begin.

The architecture is substantially designed, and the three founder decisions are coherent. But these critical dependencies are unresolved:
1. **No written provider confirmation** for any flow. Nothing has been sent.
2. **No legal advice** on Kintovo's role, the fund flow, VAT, or USDT.
3. **8 register items that block go-live, plus 2 that block building,** remain open (§5).
4. **The Stage 3 restore drill has never run.**
5. **The founder-decision records aren't on `main`.** `main` still has the original package, which contains the superseded "fee deducted from the professional" examples.
6. **The code contradicts decisions A–C in four places** (§8).

A narrow set of provider-independent preparation is safe to authorise separately (§11, column 1). That is not the start of Stage 5.

## 2. Documents and code inspected

- **State:** `main` = `5086c3e`. Stage 4 decision work = branch `stage4-founder-decisions-2026-12-02` @ `4731bea`, **not merged** (13 files, +273/−15 against `main`).
- **Documents:**
  - `docs/finance/README.md`, `01`–`09`, `10-founder-decisions-2026-12-02.md`, `11-decision-register.md`, `STAGE_4_COMPLETION_STATUS.md` (branch);
  - `docs/architecture/payment-readiness.md`, `docs/paga-integration-audit.md`;
  - `docs/restore-tests.md`, `docs/restore-drill-plan-2026-12-02.md`.
- **Code (`main`):**
  - `src/server/payment-fees.ts`, `payment-providers.ts`, `payments.ts`;
  - `paga*.ts`, `outbox-handlers.ts`, `ledger.ts`, `ledger-projector.ts`;
  - `app/workspace/projects/delivery-actions.ts`, `app/workspace/operations/finance/actions.ts`;
  - `app/api/webhooks/{paga/*,payments,attribution}`;
  - `prisma/schema.prisma`.
- **No finance code has changed since the Stage 4 package (`3d732a6`).** `git log 3d732a6..main` on those paths is empty.

## 3. Founder decisions: documentation, data model, code

| Decision | Documentation (branch) | Data model (`main`) | Code (`main`) | Consistent? |
|---|---|---|---|---|
| A. Pay per approved milestone; approval ≠ payment or escrow | DR-001 §1, §4 (separate payment status); 07 updated | `CompensationObligation.status` mixes obligation and settlement (`PENDING`, `SIMULATED_PAID`, `PROVIDER_CONFIRMED_PAID`, `DISPUTED`…). There is no payment-intent or collection record for a business payment. | Approval creates the obligation **and queues a Paga transfer from the organisation's pre-funded Paga sub-account** (`delivery-actions.ts:195,203`). That is the wallet model (Model C), not "business pays per milestone". | **No** |
| B. Business pays the fee on top | DR-001 §3; 03 and 04 corrected on the branch, **still uncorrected on `main`** | No fee fields anywhere | `payment-fees.ts:20`: `feePayer: "RECIPIENT"` deducts the platform fee from the recipient, and the default path deducts the provider fee from the recipient. It's unused. | **No** |
| C. % fee per milestone, configurable, snapshotted | DR-001 §3 | `AgreementVersion` and `CompensationObligation` have **no** fee-rate or fee-amount field; `PLATFORM_FEE_BPS` is an env variable, not stored per agreement | No fee is charged anywhere | **No:** a snapshot isn't possible yet |

## 4. Financial architecture assessment

| Area | Assessment |
|---|---|
| **Ledger** | Double-entry design (04) with balanced-per-asset enforcement in code (`ledger.ts`, BigInt minor units, idempotent journal keys). It runs in **shadow mode** over Paga records only. Not yet designed into code: obligation and fee accounts (`COMMISSION_PENDING`, `PROVIDER_FEES`, `FX_DIFFERENCE`, `CHARGEBACKS`, `SUSPENSE`); the maker-checker adjustment flow; reconciliation runs and items. Design auditable: **yes**. Implementation: **partial**. |
| **Money arithmetic** | Ledger and Paga ledger tables use BigInt minor units. But: obligations, agreements, milestones and withdrawals use **`Int` whole major units** (no kobo or cents; about 2.1 bn cap). Provider amounts are converted with floating-point `Math.round(amount * 100)` in `webhooks/paga/accounts/route.ts:18`, `webhooks/paga/usd/route.ts:10`, `paga-accounts.ts:73` and `earnings/paga-actions.ts:64`, although an exact string-based `ngnToMinor` exists. Low practical risk for 2-decimal NGN, but it breaks the stated no-float rule. Fix before Stage 5. |
| **Currencies** | Product contracts accept NGN, USD, GBP and EUR (free text, whole units). No USDT in the product. Registry design (03) separates contract, collection, settlement and payout assets, plus FX quotes and per-network USDT. **Realistic at launch: NGN only.** USD inbound (Paga settles to NGN; Paystack USD to a Zenith domiciliary account) after written answers. EUR and GBP: no confirmed payout route. USDT: deferred (CBN Non-Security VA Regulations, November 2026). |
| **Payment lifecycle** | DR-001 §4 defines independent statuses. Code has none of them: there is no collection step at all. Idempotency, webhook verification, retries and the outbox are strong for **Paga Sandbox** flows (unique references, P2002 deduplication, constant-time SHA-512 hash checks, status re-query on unknown outcome, `DEAD` alerting). |
| **Refunds and disputes** | See §4a. |

### 4a. Refund and dispute scenarios

| Scenario | Designed handling | Code today | Open dependency |
|---|---|---|---|
| Dispute after approval, before collection | `ON_HOLD_DISPUTE`: no payment request | Dispute recorded; obligation unchanged (`delivery-actions.ts:298` skips `APPROVED`) | Founder (register 6) |
| Collected, not yet settled to the professional | Hold only if the provider supports it. **New evidence:** Paystack sub-accounts accept `settlement_schedule: "manual"`, meaning payout "only … when requested" (search summary of the Paystack Subaccount API; the docs page can't be fetched directly). | n/a | Paystack written confirmation; **counsel: Kintovo-controlled release may be escrow-like** |
| Payout completed | Recovery only by consent or dispute outcome; Kintovo absorbs otherwise | `REFUND_ADJUSTMENT_REQUIRED` pattern exists for campaign bonuses only | Founder (7), counsel (clawback terms) |
| Business requests a refund | Separate rules for the professional's share and Kintovo's fee | Generic webhook (disabled) and simulated refunds only | Founder (7), provider split-refund behaviour |
| Chargeback | `CHARGED_BACK` status and `CHARGEBACKS` account | Not implemented | Provider liability terms (Flutterwave MSA §7 debits the merchant) |
| Provider reversal | `REVERSED` → Finance review | Implemented for Paga payouts (reimbursement only after a provider-confirmed reversal) | — |

## 5. Commercial decision register (every item in 11, plus additions)

**Founder approval required for every item.** Blocks:
- **Build** = Stage 5 can build behind config;
- **Go-live** = blocks real money;
- **No** = deferrable.

| # | Question | Status | Evidence | Recommended approach (not a decision) | Blocks |
|---|---|---|---|---|---|
| 1 | Fee percentage | Open | Benchmarks: Upwork 5%/10%, Fiverr 5.5% (11) | Cost model plus 5–10 customer interviews; configurable | Go-live |
| 1a | When the rate is snapshotted | Open | DR-001 §3 | At agreement acceptance | **Build** (schema) |
| 1b | Rate for amended agreements | Open | Change request = new version | Rate in force at the new version's acceptance | Build |
| 2 | Minimum and maximum fee | Open | Small-order fees at Upwork and Fiverr | Config fields, off | No |
| 3 | Fee basis and rounding | Open | — | Final agreed amount; round half up | Build |
| 4 | Who bears provider charges | Open | Paystack default bearer = main account (Kintovo); Flutterwave: customers by default | Business, as a disclosed line; never the professional | Go-live |
| 5 | Payment fails after approval | Open | — | Retry window, then restrict new work; terms needed | Go-live |
| 6 | Dispute after approval | Open; **code gap** | §4a | Hold before collection; refund or recovery after | Go-live |
| 7 | Refunds and chargebacks | Open | Flutterwave MSA | Per 11 | Go-live |
| 8 | Partial payments | Partly defined | Negotiated partial settlement exists | Keep existing feature only | No |
| 9 | FX handling | Open | Paga: rate on arrival | Business bears FX as a disclosed line | Go-live (non-NGN) |
| 10 | Creators vs professionals | Open | Creators are paid per campaign obligation, not per milestone | Same rate on each campaign obligation, or none until decided | Build |
| 11 | Per-category rates | Open | — | One global rate | No |
| 12 | VAT on the fee | Open | VAT 7.5% (adviser summaries) | Separate line once counsel confirms | Go-live |
| 13 | Launch currencies | Open | §4 | NGN only | Go-live |
| **14 (new)** | Retire the Paga sub-account balances and withdrawal feature? | Open (02 §6 item 11) | Code is the wallet model; Paga says the merchant is the legal owner | Retire for live use unless counsel approves | **Build** (decides the Stage 5 rework) |
| **15 (new)** | Payout approval threshold and second approver | Open | One Finance user approves withdrawals today | Second approver above a threshold | Go-live |
| **16 (new)** | Campaign funding: per obligation or budget upfront | Open (02 §6 item 8) | — | Per obligation (Model A) | Build |
| **17 (new)** | Use a provider's manual or delayed settlement for disputes? | New evidence (Paystack `manual`) | §4a | Only with counsel's and Paystack's written approval | Go-live |
| **18 (new)** | Retention period for financial records | Open | Money Laundering Act: 5 years (per summaries) | Per counsel | Go-live |

## 6. Provider assessment

**Evidence levels:**
- **D** = documented by the provider;
- **D\*** = from search summaries of official docs; the pages refuse automated fetch;
- **T** = published terms;
- **W** = written approval for Kintovo. **W: none for any provider.**

| | Paystack | Flutterwave | Paga | Busha (USDT only) |
|---|---|---|---|---|
| Marketplace eligibility | T: "Marketplace" needs registration documents; escrow ineligible | T: marketplaces need **pre-approval** | Not addressed | Not addressed |
| KYC/KYB | Business verification | Merchant agreement | Portal KYC, reviewed within 2 working days (D) | KYB before live access (D) |
| Collection | NGN D; international cards D (3.9%); USD to Zenith domiciliary (D, support article) | NGN 2%, international 4.8% (D); local settlement by default | NGN; USD by ACH, wire or SWIFT **settled as NGN** (D) | USDT on 5 networks (D) |
| Payout | NGN transfers NGN 10/25/50 (D) | NGN 10/25/50 + VAT (D); "30+ currencies" (marketing) | NGN `depositToBank`; reference idempotency (D) | NGN or KES by quote (D) |
| Split | D\*: sub-accounts, multi-split, `bearer` defaults to **account** (main bears Paystack fees) | D: % or flat; **if a flat split exceeds the post-fee settlement, the whole settlement goes to the main account** | Sub-accounts are ledger balances owned by the merchant | — |
| Delayed or conditional | D\*: sub-account `settlement_schedule: manual` ("only … when requested"). **Not** milestone escrow; legal status unknown. | Not described | Not described | — |
| Refunds on split | Not found | Not described | `/refund/v2` for collect (D) | — |
| Chargebacks | Not found | Debited to the merchant (T, MSA §7) | Not found | n/a |
| Webhooks | D\*: HMAC-SHA512; new `Paystack-Signature` header with timestamp (300 s replay window) | Shared-secret `verif-hash` only (weak) | SHA-512 field hash; **USD webhook unsigned** | HMAC-SHA256 (D) |
| Idempotency | Reference (verify) | Recommended, not specified | Duplicate references rejected (D) | Not documented |
| Fees | Published | Published; **10% rolling reserve possible** (T) | No rate card | Per quote |

**The Flutterwave split risk still stands.** Under decision B, Kintovo's share is only the platform fee. If provider fees and the ₦50 stamp duty ever exceed it, Flutterwave's documented behaviour routes **the whole payment, including the professional's money, to Kintovo**. That would make Kintovo hold the professional's funds, the outcome decision A must avoid. Kintovo would have to guarantee fee > provider costs per transaction, or have the business bear provider fees outside the split, or choose Paystack, whose default bearer is the main account.

**Written confirmations still required:** all 18 questions in 08 §3 (13 common + 5 split questions from DR-001), plus the provider-specific ones in 08 §4. These are added:
- **Paystack:** may `settlement_schedule: manual` be used to pause a professional's settlement during a dispute? Who bears refunds and chargebacks on splits?
- **Flutterwave:** the exact behaviour when fees exceed a flat split's remainder.

Earlier research and today's searches are all dated 2 December 2026. Paystack developer pages still refuse automated fetch (HTTP 403), so the D\* items need confirming in the browser and in writing.

## 7. Legal dependencies (counsel, not provider)

No legal advice has been obtained, and none is assumed. Questions 1–15 in 06 §3 (branch) cover:
- Kintovo's role (agent, facilitator or principal);
- whether Model A splits are "collection on behalf";
- whether provider manual settlement or a Kintovo-controlled release is escrow, custody or stored value;
- whether the **current Paga sub-account design** is lawful;
- payment-service authorisation;
- KYC, KYB and AML (SCUML, NFIU), and record retention;
- FX rules for USD, EUR and GBP inflows;
- USDT under the CBN Non-Security VA Regulations (5 November 2026, from summaries; registration deadlines run from commencement) and SEC ISA 2025;
- VAT on the fee and the collection-agent rules (Nigeria Tax Act 2025);
- refund, chargeback and clawback terms;
- NDPA and GAID transfers to providers and foreign businesses.

**Provider confirmation, not counsel:** split mechanics, fee bearer, settlement timing, refunds and chargebacks on splits, currency availability, limits, reserves.

## 8. Code and schema discrepancies

| # | Current behaviour (`main`) | Intended | Severity | Correction | Blocks Stage 5 |
|---|---|---|---|---|---|
| 1 | `payment-fees.ts:20`: `RECIPIENT` deducts the platform fee from the recipient; the default path deducts the provider fee from the recipient. **Unused.** | Fee added on top; provider fees separate lines | Medium (latent) | Rewrite as `milestone + fee (+ provider fee if business bears)`; remove recipient deduction | Yes: before any fee code |
| 2 | Approval queues a Paga sub-account transfer, organisation → professional (`delivery-actions.ts:195,203,256,269`) | Approval → obligation `DUE` → business pays → verified collection → split settlement | **High** (model conflict; wallet-like) | Replace with Model A intent flow; keep Paga transfer code Sandbox-only or retire (register 14) | Yes |
| 3 | Dispute on an approved milestone doesn't change the obligation; `CompensationStatus.DISPUTED` is never set | `ON_HOLD_DISPUTE` before collection | Medium | Separate payment status; set it in the dispute transaction | Yes |
| 4 | No fee-rate snapshot on `AgreementVersion` or the obligation | `platformFeeBps` (and fee amount) frozen at acceptance | Medium | Expand migration | Yes |
| 5 | Flutterwave split fee behaviour | Professional always receives exactly the milestone amount | High if Flutterwave is chosen | Provider choice and fee bearer | Only if Flutterwave |
| 6 (new) | Floating-point conversion of provider amounts (4 places) | Exact decimal-string parsing | Low | Use `ngnToMinor` everywhere | Before live |
| 7 (new) | `Int` whole-unit amounts on contracts and obligations | `BigInt` minor units + asset code | Medium | Expand/contract migration (03 §7) | Yes |
| 8 (new) | Single-person payout approval | Maker-checker above threshold | Medium | Second approver | Before live |
| 9 (new) | DR-001, the register and the status docs are not on `main` | `main` reflects the approved decisions | Medium (documentation drift) | Merge the branch after review | Yes (clarity) |

None of 1–4 has been corrected since they were reported.

## 9. Security assessment

**Already in place:**
- server-only secrets; no `NEXT_PUBLIC` payment keys;
- Paga Live refused in code (`paga.ts:63`);
- constant-time hash checks;
- webhook deduplication (unique constraints, P2002 handled as already applied);
- status re-query for unsigned or unknown outcomes;
- transactional state changes with guarded `updateMany` claims;
- outbox retries and `DEAD` alerts;
- `reportError` → Sentry on money paths;
- Finance and Admin role checks on finance actions;
- audit log entries on money actions;
- Server Action auth test;
- dependency audit gate.

**Required before sandbox integration (Stage 5 phases 1–3):**
- adapter-level webhook verification per provider, including timestamp replay windows where offered (Paystack's new header);
- a single open payment intent per obligation (unique key);
- provider keys per environment in Vercel (Preview ≠ Production);
- the registry-gated Live switch (07 §6);
- the issue 1–4 and 7 corrections.

**Required before live money:**
- maker-checker on payouts and adjustments;
- transaction limits and a kill switch;
- daily reconciliation with an exceptions queue;
- a **successful restore drill** (§10);
- payment jobs running more often than daily (Vercel Pro or an external scheduler);
- a read-only production role for reporting;
- suspicious-activity rules;
- counsel-approved terms;
- an incident runbook for stuck or failed payments.

## 10. Stage 3 restoration status (separate from Stage 4)

- **Not executed.** `restore-drill.yml` runs: 0. `restore-drill-branch.yml` runs: 0. `docs/restore-tests.md` has no entries.
- The workflows are merged (`main` = `5086c3e`), but merged workflows are not evidence of recovery.
- Scheduled jobs: **verified.** `/api/health/jobs` → `{"notifications":"ok","outbox":"ok"}` at 13:38 UTC.
- **Stage 3 remains incomplete** until a drill passes and is recorded. That blocks live payments, not design work.

## 11. Stage 5 implementation dependencies and order

| Can begin before provider approval (founder authorisation needed) | Needs a selected provider | Needs written provider approval | Needs legal advice | Must exist before real money |
|---|---|---|---|---|
| Fix the fee calculator (issue 1); payment-status model separate from milestone (issue 3); fee snapshot fields (issue 4); `BigInt` minor units + asset registry (issue 7); exact amount parsing (issue 6); payment intent, provider transaction, FX quote and reconciliation tables; adapter interface; mock adapter tests | Adapter for that provider; its webhook verification; sandbox account; split and sub-account onboarding for professionals | Enabling split collection for marketplace use; delayed settlement use; refund and chargeback flows on splits; USD inbound | Removing or keeping the Paga wallet flow (14); dispute hold after collection (17); terms for failed payments, refunds and clawback; VAT lines; KYC duties; USDT | Restore drill passed; reconciliation running; maker-checker; limits and kill switch; frequent jobs; terms published; written provider approval; counsel sign-off |

**Recommended order:**
1. Close the Stage 3 drill.
2. Merge the decision documents.
3. Founder decisions 1a, 1b, 3, 10, 14 and 16 (they shape the schema).
4. Send provider questionnaires; brief counsel.
5. Provider-independent schema and model work (column 1).
6. Select a provider from the written answers.
7. Sandbox integration.
8. Decide the go-live register items.
9. Controlled live pilot (NGN only, low limits).

## 12. Outstanding founder decisions

§5: items **1, 1a, 1b, 3, 4, 5, 6, 7, 9, 10, 12, 13, 14, 15, 16, 17, 18** (and 2, 8, 11 deferrable). Plus authorisations:
- send the provider questionnaires (company details to fill in 08);
- engage counsel;
- run the restore drill;
- review and merge the decision branch.

## 13. Recommended actions, in priority order

1. Run the Stage 3 restore drill (`docs/restore-drill-plan-2026-12-02.md`) and record it.
2. Review and merge `stage4-founder-decisions-2026-12-02` (with this audit) so `main` reflects DR-001.
3. Fill in Kintovo's details; authorise the Paystack and Flutterwave questionnaires (with the added questions in §6), then Paga.
4. Engage Nigerian payments counsel with 06 §3 and the Paga-wallet question.
5. Decide the schema-shaping items: 1a, 1b, 3, 10, 14, 16.
6. Authorise the provider-independent preparation in §11 column 1 as a defined pre-Stage-5 task, if wanted.
7. Build the fee-rate cost model (item 1).

## 14. Final Stage 4 completion verdict

**NO-GO.**

> **Status update, 2 December 2026 (evening):** conditions 1 and 2 below are now met. The verdict stays **NO-GO** until conditions 3 to 5 are met. See §15.

| Stage 4 exit criterion (original brief) | Status |
|---|---|
| Stage 3 independently verified | **No:** the restore drill was not executed |
| Financial flows documented | Yes (02, DR-001) |
| Multi-currency and USDT architecture defined | Yes (03) |
| Ledger and reconciliation design documented | Yes (04) |
| Providers evaluated against the real model | Yes, with evidence gaps marked (05, §6) |
| Provider approvals obtained, or their status clearly documented | Status documented. **None obtained**, and no questionnaire sent. |
| Regulatory and legal questions identified | Yes (06); **none answered** |
| Provider-independent architecture ready for implementation | Design yes; **code contradicts the decisions** in 4 places |
| Stage 5 plan approved | **No** |

Stage 4 can move to **CONDITIONAL GO** when the following are done. Provider approvals and counsel's answers are needed for live launch, but they can then be tracked as Stage 5 gates rather than Stage 4 blockers.
1. The drill passes.
2. The decision branch is merged.
3. The schema-shaping decisions (1a, 1b, 3, 10, 14, 16) are made.
4. Questionnaires are sent and counsel is engaged.
5. The founder approves the Stage 5 plan with the §11 ordering.

### Sources (official, dated 2 December 2026; D\* = search summaries of these pages)

- Paystack:
  - D\*: [Split Payments](https://paystack.com/docs/payments/split-payments/), [Single split](https://paystack.com/docs/v2/payments/split-payments/single-split), [Subaccount API](https://paystack.com/docs/api/subaccount/), [Webhooks](https://paystack.com/docs/payments/webhooks/), [API keys](https://paystack.com/docs/developer-tools/api-keys/)
  - support articles: [Getting your money](https://support.paystack.com/en/articles/2125314), [Manual payouts](https://support.paystack.com/en/articles/2131074)
- Flutterwave: [Split payments](https://developer.flutterwave.com/docs/split-payments), [Terms](https://flutterwave.com/ng/terms), [Merchant service agreement](https://flutterwave.com/ng/merchant-service-agreement)
- Earlier Stage 4 sources are listed in 05 and 06.

## 15. Status update, 2 December 2026 (evening)

This section updates the audit above; the rest of the document is left as written at 13:38 UTC.

**Stage 3 restoration (§10): PASS.** Both drills ran against production with the read-only role `drill_readonly` (`PRODUCTION_READONLY_URL`) and are recorded in `docs/restore-tests.md`:

- Neon branch drill, run 46983762451: a current-data branch of production verified complete and consistent (migrations, schema, foreign keys, recovery point, file hashes, ledger balance, append-only counts). A past-data (earlier moment) drill is still recommended.
- Backup drill, run 46985887161: a full `pg_dump` restored outside Neon and verified (tables, row counts, migrations, file hashes, ledger balance).

The Stage 3 report (`docs/stage3-infrastructure-report-2026-12-02.md`, status update) now marks its critical items verified.

**Decision branch: merged.** `stage4-founder-decisions-2026-12-02` (4731bea, 7218ff3) was merged into `main` as ddfeb0a.

**Exit criteria now:**

| CONDITIONAL GO condition (§14) | Status |
|---|---|
| 1. The drill passes | **Done** |
| 2. The decision branch is merged | **Done** |
| 3. Schema-shaping decisions 1a, 1b, 3, 10, 14, 16 | Open (founder) |
| 4. Questionnaires sent and counsel engaged | Open (founder) |
| 5. Stage 5 plan approved with the §11 ordering | Open (founder) |

**Verdict: still NO-GO**, now on founder decisions, provider and counsel engagement, and plan approval only. No engineering blocker remains for Stage 4. The four code contradictions in §8 are unchanged and are Stage 5 work.
