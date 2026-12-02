# I. Stage 5 implementation plan (proposed; awaiting founder approval)

Stage 5 must not start live work until the gates in §1 are met. The engineering steps in §3 phases 1–2 can start in Sandbox as soon as the founder approves the fund-flow model.

## 1. Gates (blockers)

| # | Gate | Owner | Status |
|---|---|---|---|
| G1 | Stage 3 verified: production restore drill passed; `/api/health/jobs` 200 and monitored | Founder | **Passed, except monitoring** (updated 3 Dec 2026): restore drills passed 2 Dec (runs 46983762451, 46985887161; `docs/restore-tests.md`); `/api/health/jobs` 200 ok. Founder to confirm the UptimeRobot monitor on `/api/health/jobs`. |
| G2 | Job frequency suitable for payments (Vercel Pro `*/5`, or an external scheduler) | Founder (spend) | Open |
| G3 | Fund-flow model chosen (02 §5) and core policies decided (02 §6: commission, fee bearer, refunds, chargebacks, FX risk) | Founder | **Partly closed** (2 Dec): Model A, business-paid % fee per milestone (DR-001). Open: rate, fee bearer, failed payment, disputes, refunds and chargebacks, FX, VAT (11) |
| G4 | Counsel's written opinion on the chosen model, provider structure, tax and AML duties (06 §3) | Founder and counsel | Open |
| G5 | Written provider confirmation for each flow used (08) | Founder sends; providers reply | Open, nothing sent |
| G6 | Provider Live approval (KYB complete, agreement signed) | Founder | Open |
| G7 | USDT only: CBN-regime status of the provider, the approved network, and counsel's sign-off | Founder and counsel | Open; **USDT excluded from Stage 5 unless this closes** |

## 2. Recommended providers and flows (provisional, per 05 §4)

| Flow | Provider (primary / fallback) | Condition |
|---|---|---|
| NGN milestone and campaign collection with split settlement (Model A) | Paystack / Flutterwave | G3–G6 |
| USD from foreign businesses → NGN | Paga cross-border or Paystack international cards | G4 FX answer; G5 |
| NGN payouts outside splits (partial settlements, refunds) | Paga / Paystack transfers | G5 |
| EUR and GBP | Contract currencies only, collected via a provider that supports them, settled in NGN | G5 written currency matrix |
| USDT | None in Stage 5 | G7 |

## 3. Implementation order

| Phase | Work | Tests |
|---|---|---|
| 0 | Close G1 and G2; record a founder decision record (ADR-009 "Fund-flow model") | — |
| 1 | **Money model (expand migrations):** asset registry and capability table; `amountMinor BigInt` and `assetCode` alongside every `Int` amount; backfill; dual-write; `FxQuote`, `PaymentIntent`, `ProviderTransaction`, `ProviderEvent`, `ReconciliationRun/Item` tables | Migration gate; backfill equality test; property tests for rounding, splits and conversion (no lost minor units) |
| 2 | **Provider framework:** new adapter interface (07 §3) wrapping existing Paga code; registry-gated Live switch; webhook store-and-verify pipeline on the outbox | Contract tests per adapter with recorded Sandbox responses; signature tests (valid, tampered, stale); duplicate-event tests |
| 3 | **Collections (Sandbox):** obligation → intent → provider checkout or split → verification → journal; business UI "Pay milestone" with "confirming" state; never trusting redirects | End-to-end Sandbox runs; timeout → `UNKNOWN_OUTCOME` → recovery by status; double-click and double-webhook tests; amount and asset mismatch → exception |
| 4 | **Ledger authoritative for new payments:** postings from verified events; shadow ledger stays for legacy records; reconciliation daily | Balanced-per-asset invariant; reconciliation fixtures for each exception class |
| 5 | **Payouts and refunds:** verified destinations, maker-checker, limits, refunds and chargebacks per policy | Unauthorised payout attempts refused; role tests; reversal handling |
| 6 | **Finance console:** exceptions queue, adjustments with approver, reports per asset (revenue, fees, FX) | Audit log assertions |
| 7 | **Live pilot:** one provider, NGN only, low limits, selected businesses; daily reconciliation reviewed by a person for 30 days | Pilot runbook; rollback = kill switch |
| 8 | Extend: USD inbound, more providers, higher limits; retire the Paga sub-account wallet flow per counsel | — |

## 4. Dependencies

- Stage 3 platform:
  - outbox;
  - job heartbeat;
  - Sentry `reportError`;
  - migration gate;
  - restore drill.
- Existing code to reuse:
  - Paga client and hash helpers;
  - outbox handlers;
  - `ledger.ts` and `ledger-projector.ts`;
  - finance roles;
  - withdrawal review delay.
- External:
  - provider Sandbox and Live accounts;
  - counsel;
  - Vercel plan for job frequency.

## 5. Testing requirements (exit criteria for going live)

- Every state transition is covered by unit and integration tests, including duplicate, late and out-of-order webhooks.
- Sandbox end-to-end for every enabled flow, with evidence captured (references, ledger entries, reconciliation result).
- Reconciliation of a full Sandbox day with zero unexplained exceptions.
- Security tests:
  - forged and replayed webhooks rejected;
  - redirect-only "success" doesn't confirm;
  - non-Finance users can't approve payouts;
  - Live keys refused while the registry isn't approved.
- Restore drill run after the money tables exist, with a pass recorded.
- Incident runbook for "payment stuck", "payout failed or reversed", "provider outage" and "suspected fraud".

## 6. Outstanding approvals and blockers (summary)

G1–G7 above, plus the founder decisions in 02 §6. **No provider approval exists today.** The plan is ready to execute once the founder approves it and the gates for each phase close.
