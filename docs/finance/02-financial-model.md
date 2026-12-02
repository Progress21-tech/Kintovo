# B. Kintovo financial model

What the product does today with money, taken from the code (2 December 2026), and the full lifecycle each transaction type needs. Where the product has no rule, the gap is listed as a **founder decision** (§6), not invented here.

## 1. Parties

| Party | Role in money flows |
|---|---|
| Business (organisation) | Agrees project and campaign terms; owes compensation once work is approved. Members need `canApproveSpend` to approve spend. |
| Professional (specialist) | Delivers project milestones; is owed compensation |
| Creator | Delivers campaign content; is owed a fixed fee and performance bonuses |
| Kintovo | Runs the platform. **Decided (DR-001, 2 Dec 2026):** the business pays Kintovo a platform fee, a percentage of each milestone, on top of the professional's compensation; **the rate is not decided**. **No commission is charged today**: `PLATFORM_FEE_BPS` exists only as a fee calculator (`payment-fees.ts`) that nothing calls. |
| Finance and Admin staff | Review withdrawals, reconcile Paga transfers, record adjustments (`/workspace/operations/finance`) |
| Payment providers | Paga (Sandbox only). The others are candidates. |

## 2. What creates or changes a financial obligation today

| Event (code) | Financial effect today |
|---|---|
| Proposal and counteroffer (`engagements/actions.ts`) | Price and currency (`NGN`, `USD`, `GBP` or `EUR`, whole units) are negotiated. **No obligation.** |
| Agreement accepted (`AgreementVersion.amount/currency`) | Contract price fixed; milestones carry `amount` and `currency`. **No obligation and no collection.** |
| Change request accepted (`delivery-actions.ts`) | Creates a new agreement version `PENDING_ACCEPTANCE` with the proposed amount. Both parties must accept. No collection of the difference. |
| **Milestone approved** (`delivery-actions.ts:192`) | Creates `CompensationObligation` (`MILESTONE-<id>`, status `PENDING`), `LedgerEntry EARNED_ON_APPROVAL` and a queued Paga transfer |
| **Partial settlement accepted** (`delivery-actions.ts:253`) | Obligation for the reduced amount, `LedgerEntry PARTIAL_SETTLEMENT`; any linked dispute is resolved |
| Dispute opened or resolved | Records `amountAffected` and a resolution note. **No money effect** unless resolved through a partial settlement. |
| **Campaign content published** (`campaigns/actions.ts:187`) | Obligation for the creator's `fixedFee` (`CAMPAIGN-<creatorId>`), created once |
| **Campaign conversion approved** (`campaigns/actions.ts:235`) | Bonus = `floor(amount × bonusRate / 10000)`, capped. Obligation `BONUS-<attributionId>`. |
| Conversion refunded (signed webhook) | If the bonus is unpaid: obligation `REFUNDED` plus `BONUS_REVERSED_REFUND`. If paid: `REFUND_ADJUSTMENT_REQUIRED` for Finance; never clawed back automatically. |
| Business "funding" (`funding/actions.ts`) | Paga Sandbox: an NGN sub-account for the organisation, and USD bank-transfer instructions that settle **as NGN** into that sub-account |
| Compensation transfer (`paga-compensation.ts`) | Paga Sandbox: moves NGN from the organisation's sub-account to the talent's sub-account. NGN only; other currencies are refused. |
| Withdrawal (`earnings/actions.ts`, `paga-payouts.ts`) | Talent asks to withdraw an NGN balance after a review delay. Finance reviews, then Paga charges the talent's sub-account and pays a bank account. Reversals are reimbursed. |
| Finance simulated actions | Mark paid, failed or refunded, or adjust, for **simulated** obligations only |

## 3. Critical finding about the current Paga design

The Paga Sandbox design gives **businesses and talent their own balances** in Paga sub-accounts. Kintovo is their **legal owner** (Paga: "you remain its legal owner"), and talent withdraw from them. Functionally, that is a stored balance held for third parties: a wallet-like or collection-on-behalf arrangement. The brief rules out customer wallets and holding customer funds unless the legal structure and provider permission are established. Neither is.

**Recommendation:**
- Keep this design in Sandbox only, as reference.
- Do not take it to Live.
- Design Stage 5 so that **Kintovo never holds the business's or the talent's money**: either a direct-settlement flow (§5, Model A) or a licensed third party that holds funds (Model B), as counsel advises.

This is the single biggest decision in Stage 4.

## 4. Transaction lifecycles (target)

Each row is one transaction type. "Records" are what must exist (see the ledger spec, 04).

### A. Business collections

| Type | Lifecycle | Responsible | Financial impact | Records | Failure states |
|---|---|---|---|---|---|
| Milestone payment (project or individual professional) | `DUE` (when the obligation becomes payable, per the decision in §6) → `PAYMENT_PENDING` (checkout or transfer started) → `CONFIRMED` (verified with the provider) → `SETTLED` (provider settled to the recipients) | Business pays; Kintovo initiates and verifies | Business receivable cleared; talent payable and platform fee recognised | Payment intent, provider transaction, journal entries, fee lines | Abandoned, failed, partial or overpaid, wrong currency, duplicate attempt, chargeback |
| Campaign funding (fixed fees) | Same as above, once per creator obligation (or a campaign budget, if founder decides) | Business | Same | Same | Same |
| Campaign bonus | Due when a conversion is approved | Business | Same | Same | Conversion later refunded (adjustment) |
| Approved extra charge (change request) | A new milestone or amount from the accepted new agreement version → as a milestone payment | Business | Same | Agreement version link | Agreement not accepted by both parties |
| Outstanding balance | Aggregation of `DUE` intents; reminder; same flow | Business | Same | Same | Overdue (no penalty rules exist) |

### B. Payouts

| Type | Lifecycle | Notes |
|---|---|---|
| Professional or creator compensation | `PAYABLE` (once the provider confirms collection) → `PAYOUT_INITIATED` → `PAID` or `FAILED` or `REVERSED` | With a split (Model A), payout is the provider settling the talent's share straight to the talent's verified bank; Kintovo initiates nothing separately |
| Partial payout | Only via an accepted partial settlement (exists). No other partial payouts. | Founder decision whether to allow more |
| Bonuses | As compensation | Referral compensation outside campaigns: **does not exist** in the product |
| Payout failure or reversal | `FAILED` (provider says so) → retry with the same reference, or fix the destination → `REVERSED` → re-pay after Finance review | Never re-pay without provider confirmation of failure or reversal (the existing payout code already follows this) |

### C. Platform revenue

| Type | Status | Notes |
|---|---|---|
| Commission on each payment | **Not implemented.** Decided (DR-001): a % of each milestone, paid by the business on top; rate open (11, item 1) | Recognised as revenue only when the collection is confirmed |
| Service fees (business side) | Not implemented | Decision needed |
| Provider fees | Borne by someone: decision | Recorded separately, never netted silently |
| Refund of fees | Policy needed | Whether Kintovo refunds its commission on a refund |
| Revenue reporting | Not implemented | From ledger `PLATFORM_REVENUE` accounts per asset |

### D. Exceptional transactions

| Case | Handling |
|---|---|
| Refund (before talent settlement) | Refund via the provider with a unique reference; reverse the receivable and payable. Requires founder refund policy. |
| Refund after talent was paid | **Not automatic.** Finance case: recover from talent by agreement, or Kintovo absorbs. Policy needed. The same principle as `REFUND_ADJUSTMENT_REQUIRED` today. |
| Payment reversal or chargeback | Provider event → `CHARGEBACK` journal; dispute evidence from milestone submissions and approvals; liability per the provider contract (Flutterwave MSA §7 debits the merchant) |
| Dispute on a milestone | Payment stays `DUE` and not collected (Model A), or held by the licensed holder (Model B). Resolution: full, partial (exists) or none. |
| Duplicate payment attempt | One open payment intent per obligation (unique key); provider reference reuse; a second confirmed payment → overpayment record → refund |
| Failed collection | Intent `FAILED`; obligation remains `DUE`; the business is notified |
| Incorrect amount (under or over) | Recorded as received; difference to `SUSPENSE`; Finance resolves (top-up request or refund). Never silently accepted as full. |
| Currency conversion difference | Contract amount vs. converted received amount → `FX_DIFFERENCE` journal, borne per the FX policy (03 §5) |
| Reconciliation discrepancy | Reconciliation exception queue (04 §6) |

## 5. Fund-flow models

| | Model A: pay on approval, direct split settlement (recommended starting point) | Model B: prefunding with a licensed holder | Model C: today's Paga sub-accounts |
|---|---|---|---|
| How it works | When a milestone is approved, the business pays that milestone plus Kintovo's platform fee (DR-001). The provider splits it at settlement: the talent's share to the talent's verified bank (sub-account), and Kintovo's commission to Kintovo. | The business pays upfront into an account held by a licensed escrow or trust provider; released on approval | The business tops up a Kintovo-owned sub-account; Kintovo moves money to talent sub-accounts; talent withdraw |
| Kintovo holds third-party money? | No: provider settles each party directly (subject to provider confirmation) | No, if the holder is licensed and the contract says so | **Yes, functionally** |
| Talent payment risk | Talent delivers before payment is secured (business may not pay) | Low | Low |
| Provider support | Split payments are documented by Paystack and Flutterwave. Not conditional release; Model A doesn't need it. | Needs a licensed escrow or trustee partner; **none identified** among the candidates (Paystack lists escrow as an unsupported business) | Documented by Paga; legality and permission unconfirmed |
| Legal risk | Lowest; still needs the provider's marketplace approval and counsel's confirmation | Depends on the partner | Highest |

Model A's main weakness is non-payment after approval. Mitigations without holding funds:
- smaller, more frequent milestones;
- payment required before the next milestone starts;
- a business payment track record or credit limit;
- account restriction for unpaid approved milestones.

## 6. Founder decisions needed (not present in the product)

1. **Fund-flow model:** ~~A, B or another (§5)~~ **Decided: Model A (DR-001, 2 Dec 2026)**, provisional, pending provider and legal confirmation.
2. **Commission:** **payer and basis decided** (the business, on top; % per milestone; DR-001). **Still open:** the rate, and refund treatment (11, items 1 and 7).
3. **Who bears provider fees:** collection, payout and FX.
4. **When a milestone becomes payable:** on approval (Model A), on agreement acceptance (prefunding), or a deposit model.
5. **Refund policy** before and after talent is paid, including clawback consent in the talent terms.
6. **Chargeback liability:** Kintovo absorbs or recovers from talent.
7. **FX risk bearer** (03 §5).
8. **Campaign funding:** per creator obligation, or a campaign budget paid upfront (prefunding raises Model B questions).
9. **Partial payouts:** only negotiated partial settlements (today), or more.
10. **Currencies offered:** which of NGN, USD, EUR, GBP and USDT are actually offered at launch, given provider findings (05).
11. **Withdraw balances:** the Paga sub-account and withdrawal feature is retired or kept, subject to counsel.
