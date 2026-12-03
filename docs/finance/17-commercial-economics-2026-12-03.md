# Commercial economics: fees, affordability and revenue model (3 December 2026)

**Status:** analysis only.
- **No commission rate is chosen.** 5%, 8% and 10% are hypotheses to test, not decisions.
- No provider price is agreed. Each rate below is labelled with its source and confidence (see `16` for evidence codes).

## 1. Cost and revenue lines

| Line | Who it's paid to | Rate used here | Source and confidence |
|---|---|---|---|
| Escrow fee | Escrow provider | 2% of the escrow amount, **capped at ₦10,000** | Payluk public merchant rate, D (3 Dec 2026). The cap *includes* the merchant's commission "unless agreed otherwise"; see §3. |
| Funding (business pays into escrow) | Escrow provider | Bank transfer: **₦0**. Card: 1.5% + ₦100 above ₦2,500. | Payluk, D |
| Payout (release to the professional's bank) | Escrow provider | ₦10 (≤ ₦5,000), ₦100 (₦5,001–50,000), ₦50 (> ₦50,000), + 7.5% VAT | Payluk withdrawal fees, D |
| Stamp duty | Government, via the provider | ₦50 on receipts above ₦10,000 | Flutterwave docs, D. **Whether it applies to escrow funding is unverified.** |
| Processing, without escrow (Model A baseline) | Processor | 2% + 7.5% VAT on the fee | Flutterwave local, D (3 Dec 2026). Paystack 1.5% + ₦100, cap ₦2,000: unverified today (403). |
| VAT on Kintovo's fee | Tax authority, collected by Kintovo | 7.5% of the fee, **if counsel confirms** (register 12) | Adviser summaries. Pass-through: it is never Kintovo revenue. |
| FX spread | Provider | Not modelled: NGN-only pilot | — |
| Refund and chargeback losses | Kintovo, when unrecoverable | Not modelled per transaction; budget them as an operating cost | — |
| **Kintovo platform fee** | **Kintovo** | 5%, 8% or 10% of the milestone (hypothetical) | DR-001 B and C |

**No double counting:**
- Under escrow, the business funds by bank transfer through the escrow provider. **There is no separate processor fee** on the milestone.
- The processor line appears only in the Model A baseline.
- VAT on the fee is shown as a cost to the business, never as Kintovo revenue.

## 2. Simulations (illustrative, NGN)

**Assumptions:**
- escrow at the Payluk public rate;
- funding by bank transfer;
- one release per milestone;
- VAT on the fee applies;
- the stamp duty assumption is as in §1.

"Business pays" = milestone + Kintovo fee + VAT on the fee + any charges the business bears. **The professional's gross compensation is always the milestone amount.**

### 2.1 Line-by-line at a hypothetical 8%

| Milestone (professional's pay) | Kintovo fee | VAT on fee | Escrow fee | Payout | Stamp duty | **Option A**: business pays | Option A: Kintovo net | **Option B**: business pays | Option B: Kintovo net |
|---|---|---|---|---|---|---|---|---|---|
| ₦20,000 | ₦1,600 | ₦120 | ₦400 | ₦108 | ₦50 | ₦22,278 | ₦1,600 | ₦21,720 | ₦1,043 |
| ₦50,000 | ₦4,000 | ₦300 | ₦1,000 | ₦108 | ₦50 | ₦55,458 | ₦4,000 | ₦54,300 | ₦2,843 |
| ₦100,000 | ₦8,000 | ₦600 | ₦2,000 | ₦54 | ₦50 | ₦110,704 | ₦8,000 | ₦108,600 | ₦5,896 |
| ₦200,000 | ₦16,000 | ₦1,200 | ₦4,000 | ₦54 | ₦50 | ₦221,304 | ₦16,000 | ₦217,200 | ₦11,896 |
| ₦1,000,000 | ₦80,000 | ₦6,000 | ₦10,000 | ₦54 | ₦50 | ₦1,096,104 | ₦80,000 | ₦1,086,000 | ₦69,896 |

**Kintovo's gross revenue is the fee.** Its net contribution is the fee minus any charges it bears. Under Option A it bears none, apart from unrecoverable refunds and chargebacks.

### 2.2 Option A: the business bears all disclosed escrow, payout and stamp-duty charges

| Milestone | 5%: business pays | 5%: Kintovo net | 8%: business pays | 8%: Kintovo net | 10%: business pays | 10%: Kintovo net | Total extra over the milestone at 8% |
|---|---|---|---|---|---|---|---|
| ₦20,000 | ₦21,633 | ₦1,000 | ₦22,278 | ₦1,600 | ₦22,708 | ₦2,000 | 11.4% |
| ₦50,000 | ₦53,845 | ₦2,500 | ₦55,458 | ₦4,000 | ₦56,533 | ₦5,000 | 10.9% |
| ₦100,000 | ₦107,479 | ₦5,000 | ₦110,704 | ₦8,000 | ₦112,854 | ₦10,000 | 10.7% |
| ₦200,000 | ₦214,854 | ₦10,000 | ₦221,304 | ₦16,000 | ₦225,604 | ₦20,000 | 10.7% |
| ₦1,000,000 | ₦1,063,854 | ₦50,000 | ₦1,096,104 | ₦80,000 | ₦1,117,604 | ₦100,000 | 9.6% |

### 2.3 Option B: Kintovo absorbs the escrow, payout and stamp-duty charges

| Milestone | 5%: business pays | 5%: Kintovo net | 8%: business pays | 8%: Kintovo net | 10%: business pays | 10%: Kintovo net | Total extra at 8% |
|---|---|---|---|---|---|---|---|
| ₦20,000 | ₦21,075 | ₦443 | ₦21,720 | ₦1,043 | ₦22,150 | ₦1,443 | 8.6% |
| ₦50,000 | ₦52,688 | ₦1,343 | ₦54,300 | ₦2,843 | ₦55,375 | ₦3,843 | 8.6% |
| ₦100,000 | ₦105,375 | ₦2,896 | ₦108,600 | ₦5,896 | ₦110,750 | ₦7,896 | 8.6% |
| ₦200,000 | ₦210,750 | ₦5,896 | ₦217,200 | ₦11,896 | ₦221,500 | ₦15,896 | 8.6% |
| ₦1,000,000 | ₦1,053,750 | ₦39,896 | ₦1,086,000 | ₦69,896 | ₦1,107,500 | ₦89,896 | 8.6% |

Under Option B, the business sees one simple price: the fee + VAT. Kintovo gives up between about 20% and 56% of its fee on milestones of ₦200,000 or less, depending on the rate and size (about 10–20% at ₦1,000,000). At a 5% fee on a ₦20,000 milestone, Kintovo keeps only ₦443.

### 2.4 Option C: negotiated integrated pricing (hypothetical)

**Assumption, purely hypothetical:** a provider agrees one combined price of **2.5% of the milestone, capped at ₦12,500**, covering collection, escrow, payout and stamp duty. It is billed to the business as one disclosed line. No provider has offered this.

| Milestone | 5%: business pays | 5%: Kintovo net | 8%: business pays | 8%: Kintovo net | 10%: business pays | 10%: Kintovo net | Total extra at 8% |
|---|---|---|---|---|---|---|---|
| ₦20,000 | ₦21,575 | ₦1,000 | ₦22,220 | ₦1,600 | ₦22,650 | ₦2,000 | 11.1% |
| ₦50,000 | ₦53,938 | ₦2,500 | ₦55,550 | ₦4,000 | ₦56,625 | ₦5,000 | 11.1% |
| ₦100,000 | ₦107,875 | ₦5,000 | ₦111,100 | ₦8,000 | ₦113,250 | ₦10,000 | 11.1% |
| ₦200,000 | ₦215,750 | ₦10,000 | ₦222,200 | ₦16,000 | ₦226,500 | ₦20,000 | 11.1% |
| ₦1,000,000 | ₦1,066,250 | ₦50,000 | ₦1,098,500 | ₦80,000 | ₦1,120,000 | ₦100,000 | 9.8% |

The value of Option C is simplicity (one line, one provider, one reconciliation) more than price, unless volume earns a lower rate.

### 2.5 Baseline: Model A (pay after approval, no escrow; the business bears processing)

| Milestone | 5%: business pays | 8%: business pays | 10%: business pays | Total extra at 8% |
|---|---|---|---|---|
| ₦20,000 | ₦21,577 | ₦22,234 | ₦22,673 | 11.2% |
| ₦50,000 | ₦53,866 | ₦55,511 | ₦56,608 | 11.0% |
| ₦100,000 | ₦107,683 | ₦110,972 | ₦113,165 | 11.0% |
| ₦200,000 | ₦215,315 | ₦221,894 | ₦226,280 | 10.9% |
| ₦1,000,000 | ₦1,076,375 | ₦1,109,270 | ₦1,131,200 | 10.9% |

Kintovo's net is the full fee, as in Option A.

### 2.6 What the numbers say

1. **At the public rates found, escrow funded by bank transfer costs the business about the same as card or processor collection without escrow.** Compare 2.2 with 2.5: at ₦200,000 and 8%, ₦221,304 with escrow against ₦221,894 without. The escrow fee replaces the processing fee, because bank-transfer funding is free. On these public prices, **escrow doesn't make Kintovo more expensive. The commission rate does.**
2. **Card funding into escrow adds 1.5% + ₦100** (Payluk, D). Prefer bank transfer for milestones. Cards also carry chargeback risk.
3. **A high-fee escrow would price Kintovo out.**
   - EscrowPay's published 10%, split 5% client and 5% provider and capped at ₦50,000 per side per project (N, partner content), conflicts with decision B unless the business pays both halves.
   - In that case, at ₦200,000 and 8%, the business pays about **₦237,200 (+18.6%)**, against about ₦221,300 at the Payluk rate.
4. **The commission is the main driver of affordability.** At 10%, plus VAT on the fee, plus about 2% escrow, the business pays about 12.8% over the milestone (₦200,000: ₦225,604). At 5%, it pays about 7.4%.
5. **The ₦10,000 cap includes Kintovo's commission.** Under Payluk's public terms, a merchant's commission counts towards the ₦10,000 cap "unless agreed otherwise". At ₦200,000 and 8%, Kintovo's ₦16,000 alone exceeds it. Kintovo would need either:
   - a negotiated cap that excludes its commission (a written-confirmation question, 16 §5, question 9); or
   - to collect its fee in a separate payment through a processor. That costs about 2.15% of the fee (Flutterwave 2% + VAT): roughly ₦344 on a ₦16,000 fee, and two payment steps for the business.

## 3. Minimum fee

| Milestone | 5% fee | Effective rate with a ₦500 minimum | Effective rate with a ₦1,000 minimum |
|---|---|---|---|
| ₦5,000 | ₦250 | 10% | 20% |
| ₦10,000 | ₦500 | 5% | 10% |
| ₦20,000 | ₦1,000 | 5% | 5% |

The ₦500 and ₦1,000 minimums are hypothetical.

- **Fixed costs are small under escrow:** about ₦110 to ₦160 for payout + VAT + stamp duty. A minimum fee is mainly needed for Kintovo's own handling cost per milestone (support, reconciliation), not provider charges, **if the business bears the provider charges** (Option A).
- **If Kintovo absorbs charges (Option B),** the minimum needs to cover at least the escrow provider's minimums. Payluk's minimum escrow is ₦1,000 and its minimum withdrawal is ₦1,000 (D).
- **Recommendation:** support the minimum fee (`minMinor`), and set its value after provider pricing is confirmed in writing. Consider a **minimum milestone amount** (for example ₦5,000; hypothetical) rather than a high minimum fee, so very small milestones don't look expensive.

## 4. Affordability levers, in order of impact

1. The commission rate (DR-001 C, decision C).
2. Bank-transfer funding as the default.
3. A negotiated escrow rate and cap, especially excluding Kintovo's commission from the cap.
4. Who bears the charges: Option A or B.
5. A volume discount, or fee reductions under future subscriptions (§5).

## 5. Revenue models

| Model | Revenue source | Customer value | Adoption barriers | Risks | When |
|---|---|---|---|---|---|
| **A. Free to join, transaction fee** | A business-paid % fee on released milestones | No upfront cost; you pay only when work is delivered | Fee visibility at checkout | Revenue depends on volume. Off-platform leakage once trust is built (mitigated by escrow protection, which is a reason to stay). | **Launch** |
| **B. Optional business subscriptions** | A monthly fee for seats, multiple active projects, advanced reporting, procurement, workflow automation, integrations, dedicated support; possibly reduced transaction fees | Productivity for repeat buyers | Must offer value beyond the free plan | Fee reductions can cut margin. Dilutes the "free" message if introduced too early. | After the validation conditions below |
| **C. Optional professional subscriptions** | Productivity features only (portfolio analytics, proposal tools) | Optional | Low willingness to pay early | **Must never gate** applying for work, receiving agreed pay or withdrawing money | Later |
| **D. Optional creator subscriptions** | Analytics, campaign management, reporting | Optional | As C | **Must never gate** joining campaigns or receiving pay | Later |

**Recommended launch model:** free to join for all three roles. Revenue comes only from the business-paid platform fee on released milestones. No subscriptions.

**Conditions for revisiting subscriptions** (all to be met, then a founder decision):
1. At least **3 months** of pilot transactions, with released-milestone volume and repeat-business data.
2. **Repeat businesses** exist that run several concurrent projects or need multiple seats: evidence of demand for the paid features.
3. A **named set of features** exists that free users don't need, so nothing currently free is taken away.
4. **Unit economics are known:** fee revenue per business per month against the cost to serve.
5. Counsel and tax review of subscription billing (VAT, invoicing).

## 6. Hypotheses to test with businesses (before choosing the rate)

Run alongside the 5–10 interviews recommended in `13`:
1. Will businesses **fund a milestone before work starts**, if the money is held by a named, regulated third party and released on their approval?
2. Which total do they accept for a ₦200,000 milestone?
   - about ₦210,000 (5% under Option B);
   - about ₦217,000 (8% under Option B);
   - about ₦221,000 (8% under Option A, with escrow and fees shown as lines).
3. Do they prefer **one all-in fee line**, or itemised lines?
4. Bank transfer or card for funding?
