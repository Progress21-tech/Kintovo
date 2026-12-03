# Stage 5, revised plan: 5A to 5D (proposed, 3 December 2026)

**Update, 3 December 2026:** DR-002 is approved (`20`), and the founder authorised **Stage 5A only**. 5B–5D keep their gates.

**Status:** a plan, not started. It replaces the phase order in `09-stage5-implementation-plan.md` §3 **only if the founder approves it**. Until then, `09` stands as written.

**Signing DR-002 (`18`) or this plan doesn't authorise real payments.** Only Stage 5D can, and only after every gate listed there.

## Stage 5A: financial foundation (no unapproved arrangement assumed)

Safe to build once the founder approves 5A. It doesn't depend on choosing escrow vs pay-after-approval, a provider, a currency beyond NGN, or a commission rate.

| Work | Notes | Depends on |
|---|---|---|
| Asset and currency registry | NGN enabled; USD, GBP and EUR as contract currencies only; USDT absent; per-asset capability flags (`03`) | — |
| Money in minor units | `BigInt` minor units + asset code alongside the existing `Int` amounts (expand migration); exact decimal parsing in place of floating-point conversion (audit §8, issues 6 and 7) | — |
| Fee calculator rewritten | Milestone + fee (+ charges the business bears) (+ VAT if confirmed). The recipient is never reduced (audit issue 1). Rate and rounding are configuration. | The founder's choice in `13`: decision 3 (the default can follow the recommendation behind a flag) |
| Fee snapshots | `platformFeeBps`, the fee amount and `snapshotSource` on agreement versions and obligations (audit issue 4) | `13` decisions 1a and 1b (the schema supports both) |
| Obligation state machine | **Both** the DR-001 §4 payment statuses and the escrow funding statuses (15 §3), so either model can be switched on later. `ON_HOLD_DISPUTE` set in the dispute transaction (audit issue 3). | — |
| Approval flow decoupled from the Paga transfer | Approval creates the obligation only; the Paga transfer path stays Sandbox-only behind a flag (audit issue 2) | `13` decision 14 for removal; decoupling is safe either way |
| Ledger accounts | `ESCROW_HELD` (memo: funds at a third party, **not** a Kintovo asset), `PLATFORM_REVENUE`, `PROVIDER_FEES`, `VAT_PAYABLE`, `SUSPENSE`, `CHARGEBACKS`; balanced-per-asset invariant | — |
| KYC/KYB boundary | A financial verification record per user and organisation, with statuses (15 §4.2) and a provider reference. **No document storage; no provider integrated yet.** | — |
| Provider adapter interface | Collections, escrow (fund, release, refund, split), payouts, status query, webhook verification; registry-gated Live switch (`07` §3) | — |
| Webhook pipeline | Store, verify, de-duplicate and process through the outbox; signature tests (valid, tampered, stale); replay protection | — |
| Reconciliation framework | Runs, items, exception classes; daily job | — |
| Audit logging | Every fee, rate, status and verification change | — |
| **Mock provider** | A fake escrow and payment provider implementing the adapter, for end-to-end tests of both models | — |

**5A exit:** all tests pass; the restore drill is re-run after the money tables exist; no real provider is called.

## Stage 5B: approved provider, Sandbox integration

| Work | Gate |
|---|---|
| Sandbox adapter for the selected provider(s) (escrow and/or processor) | Written provider answers to `08` §3 and 16 §5; founder selection |
| Hosted KYC/KYB from that provider | Provider confirmation of the KYC split; counsel on reliance |
| Business funding UI and professional "funded / start work" gate, in Sandbox | DR-002 decisions 1, 2 and 7 signed |
| Invoice lines per DR-002 decision 3 | Signed |
| Recorded Sandbox contract tests: duplicate, late and out-of-order webhooks; amount mismatches | — |

## Stage 5C: escrow integration

Only after the escrow arrangement **and** the legal responsibilities are confirmed:
- the provider's written confirmations (16 §5), including authority, custody, the independent dispute decider (DR-002 decision 12), and bank-account destinations (decision 13);
- counsel's written advice on Kintovo's role and the escrow agreement (18 §4);
- the escrow agreement and terms drafted: review window (decision 14), fee earned on release (decision 15).

Work:
- funding → `FUNDED_IN_ESCROW` → release, refund and split instructions;
- dispute hand-off to the provider;
- reconciliation of held funds against the provider's statements;
- Sandbox end-to-end for every path: approve, timeout release, dispute release, refund, split, professional unresponsive.

## Stage 5D: live transaction readiness

**All of these must be met, and recorded:**
1. **Written provider approval** for Kintovo's model (Live account, KYB complete, agreement signed after counsel's review).
2. **Counsel's written advice** on the model, KYC duties, VAT, terms and data protection.
3. **Required authorisations and compliance arrangements** in place (for example SCUML, if counsel confirms; NDPA DPIA).
4. **Successful Sandbox and end-to-end tests** for every enabled flow, with evidence.
5. **Refund and dispute tests** passed, including chargebacks on card funding.
6. **Financial reconciliation** of a full Sandbox period with zero unexplained exceptions.
7. **Security review** of the payment surface (webhooks, keys, roles, maker-checker, kill switch).
8. Job frequency suitable for payments (gate G2 in `09`).
9. The commission rate set (DR-003) and terms published.
10. **A separate founder approval for live payments**, naming the provider, the limits and the pilot businesses.

**Then: a controlled pilot.** NGN only, low limits, selected businesses, one provider, a daily human review of reconciliation for 30 days, and a kill switch.
