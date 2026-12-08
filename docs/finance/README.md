# Kintovo Stage 4: financial architecture and payment provider approval

Prepared 2 December 2026. Architecture, provider research, compliance due diligence and approval preparation only: **no payment code was changed, no provider was contacted, and no live transaction or setting was touched.**

| # | Document | Contents |
|---|---|---|
| A | [01-stage3-verification.md](01-stage3-verification.md) | Stage 3 independently verified: not yet complete (restore drill and job heartbeat unproven); blockers for Stage 5 |
| B | [02-financial-model.md](02-financial-model.md) | Every money flow in the product today; lifecycles; fund-flow models; founder decisions |
| C | [03-currency-and-asset-architecture.md](03-currency-and-asset-architecture.md) | Asset registry (NGN, USD, EUR, GBP, USDT per network); amount roles; precision and rounding; worked examples; FX risk |
| D | [04-ledger-and-reconciliation.md](04-ledger-and-reconciliation.md) | Double-entry ledger (not a wallet); chart of accounts; events; audit; daily reconciliation |
| E | [05-provider-comparison.md](05-provider-comparison.md) | Paga, Paystack, Flutterwave and Busha against the same criteria, with official sources; recommendation |
| F | [06-regulatory-assessment.md](06-regulatory-assessment.md) | CBN, SEC, NFIU/SCUML, NDPC and NRS; the November 2026 CBN stablecoin regulations; questions for counsel |
| G | [07-payment-architecture.md](07-payment-architecture.md) | Modules, adapter interface, lifecycles, webhooks and idempotency, security, the six milestone payment states |
| H | [08-provider-approval-package.md](08-provider-approval-package.md) | Questionnaires and email drafts (unsent); approval tracker (none approved) |
| I | [09-stage5-implementation-plan.md](09-stage5-implementation-plan.md) | Gates, providers, phases, tests (awaiting approval) |
| DR-001 | [10-founder-decisions-2026-12-02.md](10-founder-decisions-2026-12-02.md) | Founder decisions (2 Dec): pay per approved milestone; business pays a % platform fee per milestone (rate undecided); implications, fee specification, payment statuses |
| Register | [11-decision-register.md](11-decision-register.md) | Open commercial and operational decisions, with whether each blocks Stage 5 |
| Status | [STAGE_4_COMPLETION_STATUS.md](STAGE_4_COMPLETION_STATUS.md) | Completion assessment: **not complete**, and what is needed |
| Exit audit | [12-stage4-exit-audit-2026-12-02.md](12-stage4-exit-audit-2026-12-02.md) | Final audit (13:38 UTC): **NO-GO**; code discrepancies, provider evidence levels, register items 14–18, Stage 5 dependency map |
| Decision brief | [13-founder-decision-brief-2026-12-03.md](13-founder-decision-brief-2026-12-03.md) | Founder decision brief (3 Dec): decisions 1a, 1b, 3, 10, 14, 16 and the fee rate C, each with options, a recommendation and an approval block; code discrepancies; provider and counsel questions. **Nothing decided.** |
| Revised model (proposed) | [14-revised-model-executive-summary-2026-12-03.md](14-revised-model-executive-summary-2026-12-03.md) | Executive summary of the proposed revision: third-party milestone escrow funded before work, staged KYC, no wallets, free to join. **Unsigned.** |
| | [15-revised-financial-product-model-2026-12-03.md](15-revised-financial-product-model-2026-12-03.md) | Models A–E compared; lifecycle; KYC/KYB statuses; currency account options; revenue model |
| | [16-escrow-and-provider-assessment-2026-12-03.md](16-escrow-and-provider-assessment-2026-12-03.md) | Escrow providers (Payluk, EscrowPay, Payscrow, Vesicash, AtaraPay, Escrow.com) and processors, with evidence levels; written questions; none approved |
| | [17-commercial-economics-2026-12-03.md](17-commercial-economics-2026-12-03.md) | Fee simulations at hypothetical 5%, 8% and 10%; who bears charges; minimum fee; subscriptions |
| DR-002 (proposed) | [18-founder-decision-brief-dr002-proposed-2026-12-03.md](18-founder-decision-brief-dr002-proposed-2026-12-03.md) | 15 decisions with approval blocks; mapping to DR-001 and brief 13. **Nothing approved.** |
| | [19-stage5-revised-plan-2026-12-03.md](19-stage5-revised-plan-2026-12-03.md) | Stage 5A–5D with gates; followed in place of `09` §3. 5A complete (3 Dec 2026); 5B in progress (phases 1–3), 5C–5D not started |
| DR-002 | [20-dr002-founder-decisions-2026-12-03.md](20-dr002-founder-decisions-2026-12-03.md) | **Approved 3 Dec 2026** (in conversation): option A in all 15 decisions; supporting rules from `13`; amends DR-001 A's trigger; authorises Stage 5A only |
| Stage 5A | [21-stage5a-implementation-report-2026-12-03.md](21-stage5a-implementation-report-2026-12-03.md) | Financial foundation built (provider-independent; mock provider only; no money moves): registry, exact money, fee snapshots, funding state machine, ledger, KYC statuses, webhooks, reconciliation |
| Stage 5B | [22-stage5b-provider-qualification-2026-12-03.md](22-stage5b-provider-qualification-2026-12-03.md) | 5A verified (two defects fixed); Payluk, Payscrow and EscrowPay re-researched against 12 points; **no provider qualifies; none recommended**; stopped before sandbox integration |
| | [23-provider-questionnaires-2026-12-03.md](23-provider-questionnaires-2026-12-03.md) | Ready-to-send written questionnaires (common + per provider). **Not sent.** |
| Stage 5B (sandbox) | [24-stage5b-paystack-prembly-sandbox-2026-12-03.md](24-stage5b-paystack-prembly-sandbox-2026-12-03.md) | Paystack (pay-after-approval collections, never escrow) and Prembly (KYC/KYB) sandbox integrations; fake-server tests only; provider questions; production gaps. **Nothing live.** |
| | [25-stage5b-sandbox-screens-2026-12-04.md](25-stage5b-sandbox-screens-2026-12-04.md) | Screens: financial verification, milestone payments and return page, finance collections, admin verification review; scheduled retry and reconciliation. Hidden in production. |
| Stage 5B audit | [26-stage5b-code-audit-2026-12-05.md](26-stage5b-code-audit-2026-12-05.md) | Code-level audit of the Paystack and Prembly sandbox code: 2 Critical, 7 High, 18 Medium, 8 Low findings, with decisions |
| | [27-stage5b-audit-fixes-2026-12-06.md](27-stage5b-audit-fixes-2026-12-06.md) | Fixes for all Critical and High findings (Preview sandbox gate, refund at-most-once, duplicate payments, processing charge, settlement confirmation, face match and one ID per account, KYB director link, lookup limits, reconciliation paging) |
| | [28-payout-review-and-production-sandbox-2026-12-06.md](28-payout-review-and-production-sandbox-2026-12-06.md) | Payout-account review screen (M16), and the founder-approved production sandbox for named testers only |
| | [29-paga-removal-and-policy-update-2026-12-06.md](29-paga-removal-and-policy-update-2026-12-06.md) | Paga removed from the application (tables kept), Terms and Privacy rewritten (version 2026-12-06), form borders |
| | [30-dr004-wallet-model-2026-12-07.md](30-dr004-wallet-model-2026-12-07.md) | DR-004: the Paga virtual-account wallet model restored (founder decision), its conditions, and what was built |
| | [31-wallet-dashboards-2026-12-08.md](31-wallet-dashboards-2026-12-08.md) | Wallet pages for Specialists, Creators and businesses (balances, withdraw, add funds, activity), business withdrawals, and the admin payment-method switch |

## Key findings

1. **Stage 3 isn't fully proven yet:** run the restore drill, and check `/api/health/jobs` after 07:30 UTC. *Update, 3 December 2026: both are now proven. The restore drills passed on 2 December (`docs/restore-tests.md`), and `/api/health/jobs` returns ok.*
2. **Kintovo charges no commission today.** Since 2 December the founder has decided (DR-001) that the business pays a % platform fee per milestone, on top. **The rate is undecided.**
3. **The current Paga Sandbox design behaves like wallets.** Kintovo would own sub-accounts holding businesses' and talent's money. Don't take it live without counsel's opinion. The recommended starting model is **pay per approved milestone with provider split settlement** (Model A), so Kintovo never holds third-party funds.
4. **No candidate documents conditional (escrow-like) release.** Paystack lists escrow as ineligible; Flutterwave requires marketplace pre-approval.
5. **USDT:** under the CBN Non-Security Virtual Asset Regulations (dated 5 November 2026, per law-firm summaries), foreign-currency stablecoins may reach Nigerian users only through Nigerian-licensed Class 2 issuers, with token approval for payment use. Busha's status under this regime is unknown. **USDT is excluded from Stage 5 until counsel and a licensed provider confirm.**
6. **EUR and GBP:** no candidate confirmed payouts. Treat them as contract currencies only until a provider confirms in writing.

## Stage 4 completion status

**Not complete.** It can't be complete until these happen, each of which needs the founder:
- Stage 3 is verified;
- provider replies are received in writing;
- counsel has answered;
- the Stage 5 plan is approved.

Everything that can be prepared without them is done.
