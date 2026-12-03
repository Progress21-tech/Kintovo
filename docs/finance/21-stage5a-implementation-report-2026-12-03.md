# Stage 5A implementation report: financial foundation (3 December 2026)

**Scope:** Stage 5A only, as authorised by DR-002 (`20`). The work is provider-independent:
- **no real provider is called and no money moves**;
- no live escrow, no KYC provider, no wallets, no virtual accounts;
- no USD, GBP, EUR or USDT payments;
- no subscriptions and no creator campaign payments;
- no commission rate and no review-window duration.

**Branch:** `stage5a-financial-foundation`, merged into `main` by the founder on 3 December 2026 (pull request #3, eb1afc3) and deployed. See §5.

## 1. What was built

| Area | Implementation | Files |
|---|---|---|
| Currency and asset registry | NGN is the only **payment** asset; USD, GBP and EUR are **contract** currencies only; USDT is neither (the ledger still refuses it) | `src/server/finance/money.ts`; `src/server/ledger.ts` now uses the registry |
| Exact money | BigInt minor units; exact decimal parsing (no rounding, no exponents); half-up division; pro-rata; no floating point | `money.ts` |
| Fee calculator (audit issue 1) | Milestone + fee (+ VAT if configured) (+ disclosed business charges). **The recipient amount always equals the milestone.** The fee basis excludes charges and VAT. Half-up rounding. Optional min and max, with no values set. The old recipient-deducting calculator is removed. | `src/server/finance/fees.ts`, `src/server/payment-fees.ts` |
| Fee snapshots (audit issue 4) | Taken when both parties accept an agreement version, before the previous version is superseded. An unchanged amended milestone carries its rate forward; a new or repriced one takes the current rate. **With no configured rate (the case until DR-003), nothing is snapshotted and no funding can be created.** | `src/server/finance/snapshots.ts`, `app/workspace/engagements/actions.ts` |
| Funding state machine | One status set for both models: third-party escrow (preferred) and pay-after-approval (fallback). Explicit funding, release, refund, split, dispute-hold, failure and chargeback states. Out-of-order provider states are resolved by a shortest valid path. | `src/server/finance/funding-state.ts` |
| Funded-work gate | Under escrow, a professional can't start a milestone until the provider confirms the funds are secured, and needs KYC that allows starting funded work | `funding-state.ts`, `startMilestone` in `app/workspace/projects/delivery-actions.ts` |
| Funding service | Every change goes through one function: state-machine check, optimistic version lock, audit event and ledger posting **in one transaction**. Provider instructions go through the outbox and are confirmed by a status query, never by a webhook body or redirect. | `src/server/finance/funding.ts`, `escrow-outbox.ts` |
| Approval, dispute, settlement (audit issues 2 and 3) | Approval: escrow → release instruction (or **held** if the professional can't receive funds); fallback → `DUE`. Dispute: escrow → `ON_HOLD_DISPUTE`, provider notified and **the provider decides** (decision 12); fallback → no payment request; a pending legacy obligation is marked `DISPUTED`. An accepted partial settlement becomes a provider split (escrow), or a re-priced `DUE` amount (fallback). | `delivery-actions.ts` |
| Paga wallet retired (`13` item 14) | Approval and settlement no longer queue a Paga transfer. The recovery sweep and the transfer handler also refuse, unless `PAGA_LEGACY_WALLET_FLOW=true` (Sandbox testing only). | `src/server/outbox-handlers.ts` |
| Ledger | Memorandum pair `ESCROW_HELD` / `ESCROW_HELD_CONTRA` per funding (never a Kintovo asset); `COMMISSION_PENDING` / `COMMISSION_DEFERRED` while held; `PLATFORM_REVENUE`, `VAT_PAYABLE`, `PROVIDER_RECEIVABLE`, `PROVIDER_FEES`, `CHARGEBACKS`, `SUSPENSE`. **Revenue only on release, reversed on refund, pro rata on a split.** Every entry balances per asset and has a fixed idempotency key. | `src/server/finance/funding-ledger.ts`, `ledger.ts` (`postJournalInTx`) |
| KYC/KYB foundation | A separate `FinancialVerification` record per user (KYC) or organisation (KYB), with statuses `NOT_STARTED`, `PENDING`, `VERIFIED`, `REQUIRES_REVIEW`, `RESTRICTED`, `REJECTED` and `EXPIRED`, and the permission table from `15` §4.2. It stores the provider reference and outcome only: **no documents or images, no upload flow, no provider integration.** Trust reviews are unchanged. | `src/server/finance/verification.ts` |
| Provider boundary | `EscrowProviderAdapter` (create funding, status, release, refund, split, dispute, webhook verification and parsing). The only adapter is a **deterministic in-process mock**; any other name throws `ProviderNotApprovedError`, and the mock refuses to run in production. | `src/server/finance/escrow-provider.ts` |
| Webhooks | Verify the signature (HMAC-SHA256 over the timestamp and body, 300 s replay window), store with `(provider, eventId)` unique, then sync from the provider's status. Duplicate, out-of-order and forged events are handled. The mock endpoint is off unless `ESCROW_MOCK_WEBHOOKS=true`, and always off in production. | `src/server/finance/provider-events.ts`, `app/api/webhooks/escrow/mock/route.ts` |
| Reconciliation | For each funding: status, amount, currency, escrow memorandum balance and fee totals against the provider and ledger. It also lists rows whose exact amount couldn't be backfilled. Results are stored as `ReconciliationRun` and `ReconciliationItem`. It is not scheduled yet (no new cron in 5A). | `src/server/finance/reconciliation.ts` |
| Configuration (all absent = off) | `payment_model` (escrow or fallback), `platform_fee` (bps, min, max), `vat_on_platform_fee`, `escrow_review_window_days`. **None is set by this work.** With no `payment_model`, no funding record is created and the product behaves as before, except that the Paga wallet transfer no longer runs. | `PlatformSetting` keys |

## 2. Database changes

**Migration:** `prisma/migrations/20261203120000_stage5a_financial_foundation/migration.sql`.

| Change | Detail |
|---|---|
| New enums | `FundingModel`, `FundingStatus`, `FinancialVerificationStatus`, `FinancialVerificationKind`, `ProviderEventStatus` |
| New tables | `MilestoneFunding` (amount, fee, VAT, charges, funded, released, refunded, fee recognised and reversed; version; unique per milestone and per provider reference), `MilestoneFundingEvent` (append-only audit; unique idempotency key), `ProviderEvent`, `ReconciliationRun`, `ReconciliationItem`, `FinancialVerification` |
| New nullable columns | `amountMinor` on `AgreementVersion`, `Milestone`, `CompensationObligation` and `MilestoneSettlementProposal`; fee snapshot fields on `AgreementVersion` and `Milestone`; fee fields on `CompensationObligation` |
| Constraints | Exactly one subject per verification. Funding amounts non-negative; total = milestone + fee + VAT + charges; released + refunded ≤ milestone; recognised + reversed fee ≤ fee. |
| Backfill | `amountMinor = amount × 100` where the currency is NGN, USD, GBP or EUR (all have 2 decimals, so it is exact). Any other currency is left NULL and reported by reconciliation, **not guessed**. |
| Dual-write | A `BEFORE INSERT OR UPDATE` trigger keeps `amountMinor` in step with the whole-unit `amount` while existing code still writes it, so no write path leaves the exact column stale |

**Safety:**
- **Expand-only:** nothing is dropped, renamed or retyped, and existing `Int` columns stay authoritative for the running code.
- It passes `scripts/check-migrations.mjs`, including the edited-migration check against `main`.
- `prisma migrate diff` reports no drift between the schema and the migrated database.
- New funding foreign keys use `ON DELETE RESTRICT`, so financial records can't be removed by cascading deletes.

**Whole-unit money fields not converted in 5A** (they are out of the pilot's scope or retired):
- `Proposal.amount`, `ChangeRequest.proposedAmount` (both flow into `AgreementVersion`, which is converted);
- `Dispute.amountAffected`;
- `Campaign.budget`, `CampaignCreator.fixedFee`, `bonusRate` and `bonusCap`, `CampaignAttribution.amount` and `bonusAmount` (campaign payments come after the pilot);
- `WithdrawalRequest.amount` and `LedgerEntry.amount` (the retired Paga wallet model and the legacy obligation log);
- `RateCeiling.amount`, `ProfessionalProfile.indicativeRate`, `ProjectBrief.budgetMin` and `budgetMax` (not payment amounts).

Each gets the same expand, backfill and trigger treatment when its flow enters scope. The contract step (making `amountMinor` authoritative and retiring `amount`) is a later, separately approved migration.

## 3. Tests

New: `src/server/finance.test.ts` (pure, 20 tests) and `src/server/finance-db.test.ts` (database, 13 tests). Both are added to `npm test`.

They cover:
- exact parsing, formatting and rounding;
- the asset registry;
- the fee basis, rounding, min and max, and that the recipient is never reduced;
- snapshots: current rate, carried forward, repriced, and none without a rate;
- state-machine transitions;
- the funded-work gate;
- the KYB gate on funding;
- release, refund and split accounting, with fee recognition on release, reversal on refund and pro rata on a split;
- that the ledger balances and replays add nothing;
- duplicate, out-of-order, forged, stale and unknown webhooks;
- the amount mismatch going to `SUSPENSE` and reconciliation flagging it;
- the release being held for an unverified professional;
- the pay-after-approval fallback;
- the Paga transfer not being queued;
- the backfill trigger;
- that **`fetch` was stubbed to fail and was never called**;
- that every non-mock provider is refused, and the mock is refused in production.

Results are in §5.

## 4. What is deliberately not done (5B and later)

- **Provider work:** any real provider adapter or webhook endpoint; provider selection; hosted KYC/KYB.
- **Interface:** a business "Fund milestone" screen, and a funding status display in the workspace.
- **Scheduling:** a scheduled reconciliation job, and the automatic review-window release (`reviewWindowDays()` returns null and nothing schedules releases).
- **Fee settings:** the commission rate (DR-003), VAT on the fee, a minimum fee value.
- **Pilot scope exclusions:** campaign funding, USD, GBP and EUR settlement, USDT, wallets, virtual accounts, subscriptions.
- **The contract migration** retiring the whole-unit columns.

## 5. Verification results

Run locally on 3 December 2026 against the local development database (the PGlite-based `prisma dev`):

| Check | Result |
|---|---|
| `prisma migrate deploy` (new migration) | Applied |
| `prisma migrate diff` (schema vs migrated database) | No difference |
| `scripts/check-migrations.mjs main` | Passed (17 migrations) |
| `tsc --noEmit` | 0 errors |
| `eslint .` | 0 errors; 10 warnings, all in files this work didn't touch |
| `npm test` | **131 tests, 131 passed, 0 failed** (30 suites, including the 33 new Stage 5A tests) |
| `next build` | Succeeded; `/api/webhooks/escrow/mock` compiled |
| Network calls during the finance tests | 0 (`fetch` stubbed to fail) |
| Production `/api/health` and `/api/health/jobs` | 200; jobs `ok` (production unchanged: this branch is not deployed) |

**Merged and deployed, 3 December 2026:** the founder merged pull request #3 into `main` (eb1afc3). Checks after the merge:

| Check | Result |
|---|---|
| Production migration (Apply database migrations to Neon, run 47036190196) | Success |
| Production `/api/health` | 200; `database: ok`, `schema: current` |
| Production `/api/health/jobs` | 200; notifications and outbox `ok` |
| CI on `main` (run [47036190222](https://github.com/Progress21-tech/Kintovo/actions/runs/47036190222)) | All steps passed, including the backup-and-restore rehearsal on a test database with the new tables |
| **Production restore drill** (Restore drill (database backup), run [47037041300](https://github.com/Progress21-tech/Kintovo/actions/runs/47037041300)) | **PASS**: the full backup of production, including the new financial tables, restored and verified (`docs/restore-tests.md`) |

**The 5A exit criteria in `19` are met:** all tests pass, the restore drill was re-run after the money tables exist, and no real provider is called. No `PlatformSetting` finance key is set in production. **Accepted, 3 December 2026:** the founder reviewed Stage 5A and accepted it, explicitly in the Claude Code conversation (no handwritten signature).

**Stage 5B is not started.** Acceptance of 5A removes that precondition, but 5B still needs its own gates in `19` (written provider answers to `16` §5, provider selection, the provider's KYC confirmation, counsel) and the founder's authorisation to start.
