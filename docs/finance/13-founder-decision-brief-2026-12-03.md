# Founder decision brief: the remaining Stage 4 decisions (3 December 2026)

> **Update, 3 December 2026:** the founder approved DR-002 (`20-dr002-founder-decisions-2026-12-03.md`), explicitly in conversation. It approves this brief's recommendations for 1a, 1b, 3, 10 and 14; decision 16 is amended by DR-002 decision 10, and decision C is replaced by DR-002 decision 11 (no rate). The approval blocks below are left blank because approval was recorded through DR-002.

> **Note added 3 December 2026 (not an amendment):** a revised model has been proposed (third-party milestone escrow, funded before work) in `14`–`19`, with an unsigned decision package `18-founder-decision-brief-dr002-proposed-2026-12-03.md`. The recommendations in this brief stay valid, except decision 16, which DR-002 decision 10 would amend. `18` §2 maps each one. Nothing here changes unless the founder signs DR-002.

**What this is:** a summary to help the founder decide. Each section ends with an approval block for that decision alone.
- **Nothing here is decided.** A "recommendation" is advice. A decision exists only when the founder fills in its approval block, and it is then recorded as DR-002 in `10-founder-decisions-*.md` and `11-decision-register.md`.
- No code, payment settings, provider configuration or existing decision (DR-001: A, B, C) was changed in preparing this brief. No provider or counsel was contacted.
- Sources: `10-founder-decisions-2026-12-02.md` (DR-001), `11-decision-register.md`, `12-stage4-exit-audit-2026-12-02.md`, `02`, `05`, `06`, `08`, `09`, and the code on `main` (b90db5d).

**How the "blocks" lines read:**
- **Stage 5 development:** engineers can't build that part properly without the answer.
- **Sandbox testing:** test-mode runs of that flow need the answer.
- **Live payments:** no real money can move until it is answered.

## Summary

| # | Decision | Recommendation | Blocks development | Blocks Sandbox | Blocks live |
|---|---|---|---|---|---|
| 1a | When the fee rate is fixed for an agreement | When both parties accept the agreement | **Yes** (database shape) | Yes | Yes |
| 1b | Which rate applies after a change request | Unchanged milestones keep their rate; new or re-priced milestones take the current rate, shown before acceptance | Yes (change requests) | Yes | Yes |
| 3 | What the fee is calculated on, and rounding | The final agreed milestone amount, excluding VAT and provider fees; whole kobo; round half up | **Yes** (fee calculator) | Yes | Yes |
| 10 | Do creators' campaign payments carry the same fee? | Yes, same method, with a separate setting so the rate can differ later | Campaign payments only | Campaign payments only | Campaign payments only |
| 14 | Retire the Paga wallet (sub-account balances and withdrawals)? | Retire it for live use | **Yes** (decides the Stage 5 rework) | Yes | Yes |
| 16 | Campaigns: paid per obligation, or a budget paid upfront? | Per obligation, with bonuses grouped into one weekly payment request | Campaign payments only | Campaign payments only | Campaign payments only |
| C | The platform fee percentage | No final number yet. Test 5%, 8% and 10% with businesses, assuming the business bears provider fees; switch on a minimum fee | No (it's a setting) | No (any test value) | **Yes** |

**The fastest route into Stage 5:** decide **1a, 3 and 14** first. They shape the database and the payment flow. 1b, 10 and 16 can follow within the first phase. C is only needed before live payments.

---

## Decision 1a: when the rate is snapshotted

**The question (register 1a):** "When the rate is snapshotted."

**Why it matters:** decision C says the fee is a configurable percentage. If Kintovo changes the percentage later, every agreement needs a clear answer to "which rate applies to me?" The answer must be stored with the agreement so any fee can be explained and recomputed later. Today nothing is stored: `AgreementVersion` has no fee field (audit §8, issue 4).

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. When both parties accept the agreement** | The business sees the total cost (milestones + fee) before committing. One rate for the whole agreement. Easy to explain and audit. | A rate change only affects new agreements, so changes take effect slowly. |
| B. When each milestone is created | New milestones follow the current rate. | The business can't see the full cost when it signs. Two milestones in one agreement can carry different rates. |
| C. When the milestone is approved or paid | Always the current rate. | The business can't know its cost when agreeing. Likely to be seen as unfair, and possibly a consumer-terms problem (counsel). |

**Recommendation: Option A.** It matches the promise in decision B: the business knows the full price up front, and the professional's amount never changes. It is also the simplest to audit: one stored rate per agreement version, copied onto each payment obligation.

**Implications:**
- **Financial:** rate increases reach revenue only through new agreements. Long agreements stay on the old rate.
- **Technical:** add `platformFeeBps` (and any minimum or maximum) to the agreement version, copied to each obligation. This is part of Stage 5 phase 1's database changes.
- **Legal:** the fee shown at acceptance becomes part of the agreement terms. Counsel should confirm the wording (06 §3, question 15).
- **Operational:** support can answer "why this fee?" by pointing to the accepted version.

**Blocks:** Stage 5 development **yes** (database shape); Sandbox yes; live yes.

> **Founder decision 1a**
> - [ ] Approve the recommendation (Option A)
> - [ ] Choose another option: ________
> - [ ] Defer. Reason: ________
>
> Signed: ________ Date: ________

---

## Decision 1b: rate for amended agreements (change requests)

**The question (register 1b):** "Rate for amended agreements (change requests)."

**Why it matters:** in Kintovo, a change request creates a new agreement version that both parties accept. If the platform rate changed after the original agreement, Kintovo must decide whether the amendment reprices everything, nothing, or only what changed.

| Option | Advantages | Disadvantages |
|---|---|---|
| A. The whole new version takes the rate in force at its acceptance (the register's provisional approach) | Simple: one rate per version | A small edit can reprice every remaining milestone. Businesses may avoid change requests, or agree changes outside Kintovo. |
| B. The original rate applies for the life of the engagement | Predictable for the business | A rate change never reaches long engagements. New work added later keeps an outdated rate indefinitely. |
| **C. Unchanged milestones keep their rate; new or re-priced milestones take the current rate, shown before acceptance** | Fair: the business keeps what it agreed, and only new commitments use the new price. Doesn't discourage change requests. | Two rates can appear in one agreement. Each milestone needs its own stored rate (which the obligation needs anyway). |

**Recommendation: Option C.** It is the version least likely to push changes off the platform, and it keeps the promise of 1a: what was agreed stays agreed. **This differs from the register's provisional approach (Option A).** The reason is that, under A, changing one deadline could reprice the whole agreement.

**Implications:**
- **Financial:** small. New work is priced at the current rate.
- **Technical:** store the rate per milestone, carried forward from the previous version when the milestone's amount is unchanged. The change-request screen shows old and new fees side by side.
- **Legal:** the change-request acceptance text should state the fee for each new or changed milestone.
- **Operational:** the invoice shows the rate per milestone line.

**Blocks:** Stage 5 development yes (change-request fee logic; it can follow 1a in the same phase); Sandbox yes; live yes.

> **Founder decision 1b**
> - [ ] Approve the recommendation (Option C)
> - [ ] Choose another option: ________
> - [ ] Defer. Reason: ________
>
> Signed: ________ Date: ________

---

## Decision 3: fee basis and rounding

**The question (register 3):** "Fee basis: before or after discounts or adjustments; rounding."

**Why it matters:** "a percentage of each milestone" needs an exact number to apply it to, and an exact rounding rule. Otherwise the business's invoice, the provider's split and Kintovo's records can disagree by a few kobo, and reconciliation flags it. The current unused calculator (`src/server/payment-fees.ts`) rounds **down** on whole naira. That is neither decided nor in minor units.

**Part 1: what the fee is calculated on**

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. The final agreed milestone amount** (after any accepted change or partial settlement; excluding VAT and provider fees) | Matches decision C exactly. No fee charged on a fee or on tax. Easy to explain. | None significant. |
| B. The total the business pays (milestone + provider fees + VAT) | Slightly more revenue | Fee on tax and on fees. Confusing, and the tax treatment is unclear (counsel). |
| C. The original amount, before any discount or reduction | Revenue is protected when amounts drop | The business pays a fee on money it never pays the professional. Hard to defend. |

**Part 2: rounding**

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Round half up, to the kobo (or cent)** | Common and easy to explain. Matches DR-001's proposal. | None significant. |
| B. Always round down (current code) | Never overcharges | Slight systematic under-collection. Differs from the documented proposal. |
| C. Round half to even (banker's rounding) | No bias across many transactions | Harder to explain to businesses. |

**Recommendation: Part 1 Option A and Part 2 Option A.** Calculate in whole minor units, using integer arithmetic only: `fee = round half up (milestone in kobo × rate in basis points ÷ 10,000)`. For a partial settlement, the fee is on the settled amount (already in DR-001). The difference between the rounding options is never more than one kobo per milestone. What matters is choosing one and testing it.

**Implications:**
- **Financial:** negligible differences. Predictable invoices.
- **Technical:** rewrite the fee calculator (audit issue 1) in minor units, with property tests showing that no kobo is lost or invented.
- **Legal:** whether VAT is charged on the fee, and shown separately, is counsel's question (06 §3, question 13). This decision keeps VAT out of the fee base either way.
- **Operational:** invoices list the milestone, the fee, any provider fee and any VAT as separate lines.

**Blocks:** Stage 5 development **yes** (calculator); Sandbox yes; live yes (and VAT needs counsel).

> **Founder decision 3**
> - [ ] Approve the recommendation (final agreed amount; kobo; round half up)
> - [ ] Choose another option: ________
> - [ ] Defer. Reason: ________
>
> Signed: ________ Date: ________

---

## Decision 10: creators vs professionals

**The question (register 10):** "Creators vs professionals: same commission?"

**Why it matters:** decision C covers "each milestone", but creators aren't paid per milestone. They're paid per campaign: a fixed fee when their content is approved, and a bonus for each approved conversion (`app/workspace/campaigns/actions.ts`). Until this is decided, campaign payments carry **no** platform fee (register: "no fee on campaigns until decided").

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Same method and rate: the fee applies to each campaign obligation (fixed fee and each bonus), with its own setting** | One rule for businesses to understand. The separate setting allows a different creator rate later without new code. | Bonuses can be small, so the provider's fixed charges matter (see decision 16 and C). |
| B. A different creator rate from launch | Can price for the creator market specifically | Needs its own evidence. Adds a second number to decide now. |
| C. No fee on campaigns at launch | Encourages early campaign use | No revenue from that product line. Harder to add a fee later. |
| D. A fee on the whole campaign budget upfront | One charge | Only works if campaigns are prefunded, which raises the fund-holding questions in decision 16 |

**Recommendation: Option A.** It's consistent with decisions B and C: the business pays a percentage on top, and the creator's amount is never reduced. A separate setting (for example `campaign_fee`, starting equal to the milestone rate) keeps the option of a different creator rate open, without deciding it now.

**Implications:**
- **Financial:** campaigns earn the same margin as projects. Small bonuses need the minimum fee or batching (decision 16), or provider costs could exceed the fee.
- **Technical:** the fee snapshot also goes on campaign obligations (the same fields as 1a). It's snapshotted when the creator joins the campaign.
- **Legal:** the same agent, facilitator or principal question as for professionals (06 §3, question 12).
- **Operational:** campaign invoices show the fee per obligation.

**Blocks:** campaign payments only. Milestone payments can be built, tested and launched without this decision.

> **Founder decision 10**
> - [ ] Approve the recommendation (Option A, separate setting)
> - [ ] Choose another option: ________
> - [ ] Defer (campaign payments stay out of the first release). Reason: ________
>
> Signed: ________ Date: ________

---

## Decision 14: retire the Paga sub-account balances and withdrawals?

**The question (register 14):** "Retire the Paga sub-account balances and withdrawal feature?"

**Why it matters:** today's Sandbox payment code is a **wallet model**:
- businesses fund a Paga sub-account in advance;
- milestone approval moves money from that balance to the professional's sub-account (`delivery-actions.ts`, from about line 190);
- professionals then request withdrawals to their bank.

Paga's documentation says the merchant (Kintovo) "remain[s] its legal owner" of sub-account funds. So Kintovo would effectively hold everyone's money. That contradicts decision A (approval starts a payment; Kintovo never presents funds as held), and it is the most serious legal question in the package (06 §3, questions 1 and 4).

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Retire it for live use.** Keep the Sandbox code until the Model A payment flow replaces it, then remove it. | Matches decision A. Removes the biggest legal risk. Stage 5 builds one payment model, not two. | The existing funding and earnings screens get reworked. Paga's other uses (for example USD inflows, or transfers for partial settlements) still need written answers. |
| B. Keep it alongside Model A as an optional wallet | Some businesses like prepaying | Two money models to build, test and reconcile. Needs counsel's approval and probably a licence. Contradicts decision A for wallet users. |
| C. Keep it for limited uses only (for example USD collection settling in NGN) | Keeps a possible USD route | Still holds funds in Kintovo-owned sub-accounts for that flow. Needs the same legal answer. |

**Recommendation: Option A.** Model A was chosen precisely so that Kintovo doesn't hold other people's money. The wallet code conflicts with it, and keeping both doubles the work. Paga can still be considered later as a provider for specific flows (transfers, USD inflows) once it confirms them in writing. That is a provider choice, not a wallet.

**Implications:**
- **Financial:** no prefunded balances to reconcile or safeguard. Businesses pay per milestone (decision A).
- **Technical:**
  - Stage 5 replaces the approval-triggered Paga transfer (audit issue 2) with the payment-request flow.
  - The funding, earnings and withdrawal screens are re-scoped.
  - Existing Sandbox records stay readable for audit. Paga Live is already refused in code (`paga.ts`).
- **Legal:** removes the "Kintovo owns sub-account funds" question for live use. Counsel should still confirm that nothing live depended on it.
- **Operational:** no withdrawal review queue for wallet balances. Payouts outside splits (partial settlements, refunds) go through the maker-checker flow (register 15).

**Blocks:** Stage 5 development **yes** (it decides the rework); Sandbox yes; live yes.

> **Founder decision 14**
> - [ ] Approve the recommendation (Option A, retire for live use)
> - [ ] Choose another option: ________
> - [ ] Defer. Reason: ________
>
> Signed: ________ Date: ________

---

## Decision 16: campaign funding

**The question (register 16):** "Campaign funding: per obligation or budget upfront."

**Why it matters:** under decision A, money moves only after something is approved. Campaigns create many small obligations: one fixed fee per creator, plus one bonus per approved conversion. Kintovo must choose between asking the business to pay each one as it arises, or collecting a budget first. Collecting first means Kintovo, or a provider on its behalf, holds money before work is approved: the prefunding model (Model B in 02 §5).

| Option | Advantages | Disadvantages |
|---|---|---|
| A. Per obligation, each paid separately | Pure Model A. No funds held. | Many small charges. The provider's fixed fees and stamp duty eat into small bonuses. Businesses get many payment requests. |
| **B. Per obligation, with bonuses grouped into one payment request per period** (for example weekly); fixed fees paid individually | Still Model A: only approved amounts are requested. Fewer, larger charges, so fixed provider costs matter less. | Creators wait up to one period for bonuses. One more scheduled job. |
| C. Campaign budget paid upfront | Creators know the money exists. One charge. | Kintovo, or a provider for it, holds unapproved funds. Same legal questions as the wallet (decision 14). Refunds of unspent budget. |
| D. A deposit upfront, the rest per obligation | Some assurance for creators | Still holds funds, so the same legal questions. More complex. |

**Recommendation: Option B.** It stays within decision A and avoids holding funds. Grouping bonuses keeps provider costs and payment-request fatigue down. The weekly period is a suggestion: choose any period, and record it in this decision.

The risk is that a business stops paying after a creator has published. This is handled the same way as for milestones: register 5 (retry window, then pause the campaign), plus lower limits for new businesses.

**Implications:**
- **Financial:** fewer provider charges on small bonuses. No money held, so nothing to safeguard.
- **Technical:**
  - a periodic job groups approved bonus obligations into one payment request (the jobs framework exists);
  - fixed fees follow the milestone flow;
  - needs the job frequency decision (Stage 5 gate G2).
- **Legal:** avoids the prefunding questions. Creator terms must state the bonus payment period and what happens if the business doesn't pay.
- **Operational:** a weekly campaign statement for businesses; creators see "approved, awaiting payment".

**Blocks:** campaign payments only.

> **Founder decision 16**
> - [ ] Approve the recommendation (Option B; period: ________)
> - [ ] Choose another option: ________
> - [ ] Defer (campaign payments stay out of the first release). Reason: ________
>
> Signed: ________ Date: ________

---

## Commission rate C: pricing analysis

**The question (register 1):** "Platform fee percentage." The basis is already decided: a percentage of each milestone, paid by the business on top (DR-001, decisions B and C).

**Why it matters:** this rate is Kintovo's only revenue from payments. Under decision B, the professional pays nothing, so the whole platform margin comes from this one number. It doesn't block building or testing, because it's a setting. It must be set before live payments.

### What is known (from the Stage 4 documents; nothing new was gathered for this brief)

| Fact | Value | Source and confidence |
|---|---|---|
| Upwork, client-side marketplace fee | 5% (Basic), 10% (Business Plus), plus a contract initiation fee | Upwork pricing pages, cited in 11 |
| Fiverr, buyer service fee | 5.5% (from September 2025), plus a small-order fee | Fiverr payment terms, cited in 11 |
| Paystack, Nigerian local payments | 1.5% + ₦100, capped at ₦2,000 | 05: pricing page **not re-read** (it refuses automated access). Confirm in writing. |
| Paystack, international cards | 3.9% (+₦100 for NGN) | 05, support article |
| Flutterwave, local / international | 2% / 4.8%; transfers ₦10–50 + VAT; possible 10% rolling reserve | 05, published pricing and terms |
| Stamp duty | ₦50 per qualifying receipt | 05 and DR-001 §5 |
| VAT | 7.5%, applying to the fee **if counsel confirms** | 11, item 12 (adviser summaries) |
| Kintovo's operating costs, expected milestone sizes, monthly volume | **Not recorded anywhere in the repository** | The founder must supply these |

**How the benchmarks differ from Kintovo** (this limits how far they can be compared):
- Upwork and Fiverr are global, mostly card-based, and charge the **worker side as well**. Kintovo charges only the business (decision B). Their worker-side charges were not verified in Stage 4. Check them before quoting a "total take" comparison.
- They operate their own payment and escrow arrangements. Kintovo, under Model A, doesn't hold funds, and pays provider fees on each collection.
- Their prices target international buyers. Kintovo's first market is Nigerian businesses paying in NGN (register 13), where price sensitivity is unknown until businesses are interviewed.

### How provider fees change the picture (illustrative arithmetic, not a decision)

**Assumptions:**
- the business pays milestone + fee;
- the provider fee is charged on that total;
- ₦50 stamp duty applies.

The table shows what's left of the fee **if Kintovo bears the provider fee**. If the business bears it (the recommendation for register 4), Kintovo keeps the whole fee.

| Milestone | 5% fee | Left after Paystack local | 8% fee | Left after Paystack local | 10% fee | Left after Paystack local |
|---|---|---|---|---|---|---|
| ₦20,000 | ₦1,000 | ₦535 | ₦1,600 | ₦1,126 | ₦2,000 | ₦1,520 |
| ₦50,000 | ₦2,500 | ₦1,563 | ₦4,000 | ₦3,040 | ₦5,000 | ₦4,025 |
| ₦200,000 | ₦10,000 | ₦7,950 | ₦16,000 | ₦13,950 | ₦20,000 | ₦17,950 |
| ₦1,000,000 | ₦50,000 | ₦47,950 | ₦80,000 | ₦77,950 | ₦100,000 | ₦97,950 |

The milestone sizes are examples, not Kintovo data.

**What this shows:**
1. **Local NGN payments:** the Paystack cap (₦2,000) makes provider cost small on large milestones. It matters on small ones. At 5%, the fee only covers Paystack's charge on milestones above about **₦4,400**.
2. **International cards are the danger:**
   - At 5%, Paystack's 3.9% leaves Kintovo under 1% of the milestone.
   - Flutterwave's 4.8% on (milestone + 5%) is **more than the whole fee**. That loses money, and on a Flutterwave split it triggers the documented behaviour where "the whole settlement goes to the main account". The professional's money would then land with Kintovo, which decision A must avoid (audit §6).
   - So for any international or Flutterwave flow, **either the business bears provider fees, or the rate must comfortably exceed the provider's percentage**.
3. **If the business bears provider fees, every naira of the fee is revenue** (before VAT, which is passed on to the tax authority). The rate then only has to cover operating costs and margin.

### Break-even volume (the founder fills in the cost)

Assuming the business bears provider fees, the monthly milestone value needed to cover operating costs is **operating cost ÷ rate**. For every ₦1,000,000 of monthly operating cost:

| Rate | Milestone value needed per month |
|---|---|
| 5% | ₦20,000,000 |
| 8% | ₦12,500,000 |
| 10% | ₦10,000,000 |
| 12% | ₦8,333,333 |

**Operating costs to add up (no figures exist in the repository):**
- hosting and services: Vercel (Pro may be needed for 5-minute jobs, gate G2), Neon, Sentry, email, domain;
- KYC, KYB and sanctions screening;
- counsel and accounting;
- support and finance staff time (reconciliation is reviewed daily during the pilot);
- refunds and chargebacks Kintovo can't recover (register 7);
- provider fees on refunds and on transfers outside splits.

### Minimum and maximum fee

- **Minimum fee:** recommended **on from launch**.
  - Small milestones and small campaign bonuses otherwise earn less than they cost.
  - On a Flutterwave split, a fee below the provider's charges sends the professional's money to Kintovo.
  - Set the value from the providers' written fee schedules, so that the minimum covers the fixed charges with room to spare.
  - Supported by the planned `minMinor` setting.
- **Maximum fee (cap):** recommended **off at launch**. A cap helps win very large contracts, but there is no evidence yet that it's needed. The `maxMinor` setting allows it later without new code.

### Recommendation on C (not a decision)

- **Don't set the final number yet.** The rate depends on two answers that don't exist: Kintovo's monthly operating cost and the expected milestone values. It also depends on register 4 (who bears provider fees).
- **Working hypothesis to test:**
  - interview 5–10 target businesses (as 11 recommends) with three price points: **5%, 8% and 10%**;
  - this assumes the business bears provider fees as a separate line, and that a minimum fee applies.
- **Why this range:** it spans the documented client-side benchmarks (5–10%). It's above the international card fee levels that make a 5% fee unsafe. And, with the professional paying nothing, the single fee must carry the whole margin.
- **Then choose** the lowest rate where `expected monthly milestone value × rate` covers operating costs plus the margin you want. Record it with its date, as DR-002.
- **Keep it configurable.** Each agreement keeps the rate it was accepted at (decision 1a).

**Blocks:** Stage 5 development no; Sandbox no (any test value); **live yes**.

> **Founder decision C**
> - [ ] Approve the process: test 5%, 8% and 10% with businesses, then set the rate (target date: ________)
> - [ ] Set the rate now: ______% (assumed monthly operating cost: ₦______; assumed monthly milestone value: ₦______)
> - [ ] Minimum fee on at launch: [ ] Yes [ ] No. Maximum fee off at launch: [ ] Yes [ ] No
>
> Signed: ________ Date: ________

**Related, but not in this brief:** register 4 (who bears provider fees) strongly affects C, and blocks live payments. The recommendation in 11 is that the business bears them as a disclosed line, never the professional.

---

## The four code discrepancies (audit §8, issues 1–4) and how Stage 5 corrects them

All four were re-checked on `main` today and are unchanged. None of them is fixed in this brief.

| # | Today (`main`) | Contradicts | Stage 5 correction | When |
|---|---|---|---|---|
| 1 | `src/server/payment-fees.ts`: the unused calculator deducts the provider fee from the recipient by default, and `feePayer: "RECIPIENT"` also deducts the platform fee. It rounds down, in whole naira. | Decision B (the professional's amount is never reduced) | Rewrite it as **milestone + fee (+ provider fee if the business bears it) (+ VAT if confirmed)**, in minor units, with decision 3's rounding. Remove every recipient deduction. Add tests proving the recipient amount always equals the milestone amount. | Phase 1, before any fee code is used |
| 2 | `app/workspace/projects/delivery-actions.ts` (from about line 190): milestone approval creates the obligation **and** queues a Paga transfer from the business's prefunded sub-account | Decision A (approval starts a payment request; money moves only after a verified collection) | Approval creates the obligation with payment status `DUE` and a payment request. The business pays through checkout. Collection is verified by a status query, then settled by split. The Paga transfer path stays Sandbox-only, then is removed (decision 14). | Phases 1–3 |
| 3 | `delivery-actions.ts` (dispute action, about line 297): a dispute on an **approved** milestone is recorded but changes nothing, so payment would continue | DR-001 §4 (`ON_HOLD_DISPUTE`) | Add the separate payment status. In the same transaction that opens the dispute, set `ON_HOLD_DISPUTE` when nothing has been collected yet, so no payment request is sent. After collection, the dispute becomes a refund or recovery case (register 6). | Phase 1 (status), phase 3 (flow) |
| 4 | `prisma/schema.prisma`: `AgreementVersion` and `CompensationObligation` have no fee-rate or fee-amount field; the rate exists only as an environment variable | Decision C and 1a (rate frozen per agreement) | Expand-only migration: add `platformFeeBps`, the fee amount and `snapshotSource` to the agreement version and obligation, per 1a and 1b. Store the rate in `PlatformSetting` with audit history. | Phase 1 |

These fixes ride on other phase 1 work in 09: the asset registry and `BigInt` minor units (audit issue 7), and exact decimal parsing (issue 6).

---

## Outstanding provider questions (nothing has been sent)

**Every provider:** the 18 common questions in `08` §3. The ones that matter most under DR-001:
- Is the marketplace model permitted?
- Can one charge be *milestone + fee*, with the professional receiving exactly the milestone amount?
- Who bears fees and stamp duty on a split?
- What happens when fees exceed Kintovo's share?
- How are refunds and chargebacks debited on splits?
- Can a split be delayed during a dispute?
- Limits, reserves, the full fee schedule, and the technical details (signatures, idempotency, reports).

| Provider | Questions specific to it (08 §4 and audit §6) |
|---|---|
| **Paystack** (proposed primary) | Written confirmation that Kintovo is eligible as a marketplace, and that commission splits aren't treated as escrow. Split settlement schedule, and whether a sub-account can be a Nigerian individual. USD card splits and the Zenith domiciliary account requirement. EUR and GBP availability. Whether `settlement_schedule: manual` may pause a professional's settlement during a dispute. Who bears refunds and chargebacks on splits. Confirmation of the local fee (1.5% + ₦100, cap ₦2,000). |
| **Flutterwave** (fallback) | Start marketplace pre-approval and list its requirements. Whether the 10% rolling reserve would apply. Currencies for collection and settlement. Payout currencies for Nigerian professionals. Whether an HMAC webhook signature is available. **The exact behaviour when fees exceed a flat split's remainder.** |
| **Paga** | Whether sub-accounts are permitted for a marketplace, and what "legal owner" means for talent funds (relevant even if decision 14 retires the wallet). USD collection (ACH, wire, SWIFT) settling in NGN: eligibility, documents, fees, FX spread. A signature for the USD webhook. EUR and GBP. API bulk payouts. |
| **Busha** (USDT only; excluded from Stage 5 unless gate G7 closes) | Status under the SEC (ARIP) and the CBN Non-Security Virtual Asset Regulations (November 2026). Customer of record for USDT-in and NGN-out flows. Approved networks and confirmations. Wrong-network deposits. Whether it can work without held balances. Idempotency, webhook retries, fees. |

The draft email and the list of documents to gather are in 08 §5–6. They can only be sent with the founder's authorisation.

---

## What legal counsel must review (06 §3; nothing has been sought)

1. **Kintovo's role and licensing:**
   - Is Kintovo an agent, a marketplace facilitator or a principal under decision A?
   - Can Model A run without Kintovo's own licence, and if not, which licence?
   - Does a provider split still count as "collecting on behalf"? (Questions 1–3, 12 and 14.)
2. **Holding funds:**
   - Is the current Paga sub-account design lawful (decision 14)?
   - Would a provider's manual or delayed settlement, or a Kintovo-controlled release, be escrow, custody or stored value? (Questions 1, 4; register 17.)
3. **Disputes, refunds and chargebacks:**
   - withholding payment during a dispute, before and after collection;
   - clawback from professionals;
   - terms for non-payment after approval (questions 4, 10 and 15; register 5–7).
4. **Tax:**
   - VAT on the fee, including for foreign businesses, and whether it must be shown separately;
   - VAT or WHT agent duties; e-invoicing (questions 7 and 13; register 12).
5. **FX:** USD, EUR and GBP inflows settled in NGN, and professionals receiving foreign currency (question 6; register 9).
6. **USDT:** the CBN Non-Security VA Regulations and SEC ISA 2025, including whether Kintovo itself must register (question 5).
7. **AML/CFT:** SCUML and NFIU registration, KYC tiers, screening, suspicious-transaction reports, and the record-retention period (question 8; register 18).
8. **Data protection:** NDPA lawful bases, a DPIA for payment and KYC data, and transfers abroad (question 9).
9. **Contracts:** review each provider's agreement before signing (reserves, set-off, liability) (question 11). The wording of the fee and change-request terms (decisions 1a, 1b and 3).

---

## Restoration drill: execution evidence

**Confirmed: the drill has successful execution evidence.** Both runs were on 2 December 2026, against production, using the read-only role `drill_readonly`:

| Drill | Run | Result |
|---|---|---|
| Neon branch drill (current-data branch of production) | [46983762451](https://github.com/Progress21-tech/Kintovo/actions/runs/46983762451) | **PASS**. Migrations, schema, foreign keys, recovery point, file hashes, ledger balance and append-only counts were all verified. |
| Backup drill (full `pg_dump`, restored outside Neon) | [46985887161](https://github.com/Progress21-tech/Kintovo/actions/runs/46985887161) | **PASS**. Backup 12 s, restore 1 s. Tables, row counts, migrations, file hashes and ledger balance were all verified. |

**Already recorded on `main`:**
- `docs/restore-tests.md`;
- the Stage 3 report's status update;
- the exit audit §15 and the completion status note.

**What isn't proven:** recovery to an *earlier moment* (a past-data branch). That is still recommended, but it isn't a Stage 4 blocker.

**Documentation update made with this brief (3 December 2026):** three finance documents still described the drill as not done. Each now has a dated note, and the original text is left as written:
- `01-stage3-verification.md`;
- `README.md` (finance);
- `09-stage5-implementation-plan.md`: gate G1 is marked as passed for the drill and the jobs heartbeat. Adding the second UptimeRobot monitor on `/api/health/jobs` is still to be confirmed by the founder.
