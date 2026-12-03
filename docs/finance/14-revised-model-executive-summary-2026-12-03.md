# Revised financial model: executive summary (3 December 2026)

**Status: proposal. Nothing here is approved.**
- DR-001 (A: pay per approved milestone; B: business pays the fee; C: % fee) remains the signed record.
- The proposed changes are in `18-founder-decision-brief-dr002-proposed-2026-12-03.md` and take effect only when signed.
- No code, schema, provider setting or account was changed. No provider or counsel was contacted.

| Document | Contents |
|---|---|
| `15-revised-financial-product-model-2026-12-03.md` | Models A–E compared, lifecycle, KYC/KYB, currency accounts, revenue model |
| `16-escrow-and-provider-assessment-2026-12-03.md` | Escrow providers researched, with evidence levels and the written questions required |
| `17-commercial-economics-2026-12-03.md` | Fee simulations at 5%, 8% and 10% (hypothetical), the minimum fee, subscriptions |
| `18-founder-decision-brief-dr002-proposed-2026-12-03.md` | 15 decisions, each with an approval block |
| `19-stage5-revised-plan-2026-12-03.md` | Stage 5A–5D and their gates |

## 1. How the revised model works

The business and the professional agree milestones. **Before each milestone starts, the business funds it into escrow held by an authorised third party.** The professional starts once the provider confirms that the funds are secured.
- **On approval,** or when the review window ends without a dispute, the provider releases the money to the professional's own bank account.
- **Disputes** keep the money held until the provider or an independent party decides.
- **Kintovo never holds the money.**

This changes **when** the business pays (before work, not after approval). It doesn't change **who** pays Kintovo's fee or **how** it is calculated.

## 2. How Kintovo makes money

A configurable percentage fee on each milestone, paid by the business on top of the professional's pay. It is earned **when the milestone is released**. Joining is free. Subscriptions may come later, and will be optional.

## 3. How businesses and professionals are protected

- **Professionals:** funded work can't go unpaid because a business disappears or refuses. The money is already secured, and it is released on approval or after the review window.
- **Businesses:** money is released only on approval, timeout or a dispute decision. Undelivered work can be refunded from escrow.
- **What remains exposed:** a business can still decline to fund the *next* milestone. The professional then hasn't started it, so loses nothing already done.

## 4. How KYC/KYB gates financial access

- **Free and minimal:** anyone with a verified email can register, build a profile, browse and prepare briefs.
- **Verification is needed before money moves:**
  - funding milestones needs business KYB (registration, directors, beneficial owners, signatory);
  - receiving releases needs professional KYC plus proof that the bank account belongs to them;
  - both are screened.
- **Statuses** (`VERIFIED`, `REQUIRES_REVIEW`, `RESTRICTED` and others) control which financial actions are allowed. A status change never takes money already in escrow.
- **Who verifies:** the regulated partner does the verification, and Kintovo stores references, not ID documents. **Kintovo keeps its own AML duties.**

## 5. How currency accounts would work

- **Launch:** no wallets and no Kintovo-issued account numbers. Businesses fund in NGN through the escrow provider; professionals are paid to their own bank account.
- **Later:**
  1. business funding references that pay straight into escrow;
  2. after provider and FX confirmation, USD, GBP and EUR receiving details for foreign businesses.
- **Spendable multi-currency balances are excluded.** They would make Kintovo, or a partner on its behalf, a stored-value operator.
- Contract currencies can stay NGN, USD, GBP and EUR, as they are now in the product. **Four-currency accounts aren't promised.**

## 6. Why launch should be free to join

- The marketplace needs businesses and talent before it can earn.
- A fee charged only when work is delivered is easy to accept.
- Subscriptions can come later, under the conditions in `17` §5. They must never be needed to apply for work, get paid or withdraw money.

## 7. How provider and escrow fees affect affordability

At the public rates found (Payluk: 2%, capped at ₦10,000; free bank-transfer funding; small payout fees), **escrow costs the business about the same as ordinary card or processor collection without escrow**: the escrow fee replaces the processing fee.

The cost the business notices comes mostly from **Kintovo's commission**. For a ₦200,000 milestone, the business's total with the charges shown as lines (Option A in `17`) is:

| Commission (hypothetical) | Business pays | Over the milestone |
|---|---|---|
| 5% | ₦214,854 | +7.4% |
| 8% | ₦221,304 | +10.7% |
| 10% | ₦225,604 | +12.8% |

**Two warnings:**
- A high-fee escrow provider would push the total above 18% (EscrowPay's published 10%, split between client and provider).
- Payluk's public cap counts Kintovo's commission inside the ₦10,000 cap, so that must be renegotiated.

## 8. What the founder must decide (`18`)

1. Fund before work?
2. Escrow as the preferred model?
3. Who bears the charges?
4. Dedicated NGN accounts?
5. Defer foreign-currency receiving accounts?
6. Exclude wallets?
7. Staged KYC?
8. Free to join?
9. Defer subscriptions?
10. Campaign scope?
11. The rate research process?
12. Kintovo must not decide escrow disputes?
13. Bank-account destinations only?
14. The review window?
15. Fee earned on release?

The six decisions in brief `13` (1a, 1b, 3, 10, 14, 16) are still unsigned. Decision 16 there would be amended by decision 10 here.

## 9. What legal and provider approvals remain

**Providers:** no provider is approved, and nothing has been sent.
- **Payluk, Payscrow and EscrowPay** are a shortlist for written questions (`16` §5).
- None has shown that the escrow company itself is authorised. Each says funds sit at a licensed bank: Safe Haven MFB (Payluk), Rubies MFB (EscrowPay), an unnamed deposit money bank (Payscrow).
- **Payluk's docs make the merchant (Kintovo) the dispute decider, and send refunds to provider wallets.** Both are unacceptable without changes (decisions 12 and 13).
- **Escrow.com** is licensed but doesn't serve Nigeria.
- **Paystack, Flutterwave and Paga** have no escrow product.
- **Paystack's pages refused automated access today**, so its facts are from earlier research.

**Counsel:**
- Kintovo's role under escrow, and whether release instructions or dispute decisions amount to control of funds;
- due diligence on an unlicensed escrow company with a bank partner;
- reliance on the provider's KYC;
- AML registration;
- VAT;
- escrow and consumer terms;
- NDPA.

See `18` §4 and `06` §3.

## 10. What can safely enter Stage 5A

These don't depend on any unapproved arrangement (`19` §5A):
- the currency registry;
- money in minor units;
- the corrected fee calculator;
- fee snapshots;
- an obligation state machine supporting both pay-after-approval and escrow;
- decoupling approval from the Paga transfer;
- ledger accounts;
- the KYC status model (no documents, no provider);
- the provider adapter interface;
- the webhook pipeline;
- reconciliation;
- audit logging;
- a mock provider for tests.

**5A still needs the founder's approval to start.**
