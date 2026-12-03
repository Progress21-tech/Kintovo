# Revised financial product model (proposed, 3 December 2026)

**Status:** proposal for founder review. **Nothing in this document is approved.**
- DR-001 (decisions A, B and C, 2 December 2026) remains the record of what the founder approved. It is not edited.
- The proposed amendments are listed in `18-founder-decision-brief-dr002-proposed-2026-12-03.md`. They take effect only when signed.
- Companion documents: provider evidence in `16-escrow-and-provider-assessment-2026-12-03.md`; costs and pricing in `17-commercial-economics-2026-12-03.md`; implementation order in `19-stage5-revised-plan-2026-12-03.md`.

## 1. What changes, and why

**The founder's concern:** under DR-001 decision A, the business pays *after* it approves a milestone. A professional can therefore finish work, have it approved, and still not be paid, if the business refuses or can't pay.

**The proposal:** fund each milestone **before** the professional starts it, with the money held by an authorised third party (milestone escrow). It is released on approval, or under the agreed timeout and dispute rules.

**Precisely how this differs from DR-001:**

| Element | DR-001 (approved 2 Dec) | Proposed model (unsigned) |
|---|---|---|
| When the business pays the milestone | After approval (decision A) | **Before work on that milestone starts**, into third-party escrow |
| When the professional starts | When the agreement is active | When the escrow provider **confirms the milestone is funded** |
| What approval does | Creates the obligation and starts the payment request | Instructs the escrow provider to **release** the funds |
| Who holds money in between | Nobody: nothing is collected until after approval | **An authorised third party** (never Kintovo) |
| Non-payment risk | Borne by the professional | Removed once the milestone is funded. What remains is the risk that the business never funds the *next* milestone, which only costs the professional unstarted work. |
| Platform fee payer and basis (decisions B, C) | Business, on top; % per milestone | **Unchanged** |
| Kintovo holds funds | No | **No** (unchanged principle) |

Decisions B and C survive unchanged. Decision A's *trigger* changes from "pay after approval" to "fund before work, release on approval". That is an **amendment awaiting signature** (DR-002 proposal 1), not an edit to history.

## 2. The five models

### 2.1 Summary of each sequence

- **Model A, pay after approval (DR-001):** agree → work → submit → approve → business pays → split settles to the professional.
- **Model B, third-party milestone escrow:** agree → business funds milestone 1 into escrow → provider confirms → work → submit → approve → release → the professional's bank. Then milestone 2 is funded, and so on.
- **Model C, partial advance:** agree → business pays a deposit (for example 30%) → work → approve → business pays the balance.
- **Model D, full prefunding:** agree → business funds **all** milestones into escrow → work proceeds milestone by milestone, each released on approval.
- **Model E, hybrid:** the protection level depends on the project size, the business's history or the customer type. For example: escrow by default; Model A only for verified repeat businesses with a payment record.

### 2.2 Comparison

| | **A. Pay after approval** | **B. Milestone escrow** | **C. Partial advance** | **D. Full prefunding** | **E. Hybrid** |
|---|---|---|---|---|---|
| **Who holds the money** | Nobody until payment, then a split pays the professional directly | Authorised escrow provider, one milestone at a time | The deposit: whoever receives it (if Kintovo or the professional, there's no safeguard; if escrow, as B). The balance: nobody. | Escrow provider, the whole project | As per the tier |
| **When the business pays** | After each approval | Before each milestone starts | Deposit at the start; balance after approval | Everything at the start | As per the tier |
| **When the professional starts** | On agreement | On confirmed funding | On confirmed deposit | On confirmed full funding | As per the tier |
| **When the professional is paid** | After the business pays, plus the settlement cycle | On release (approval or timeout), plus payout time | Deposit at the start (or on release); balance after payment | On each milestone's release | As per the tier |
| **Work rejected** | Revision or dispute; nothing collected, nothing to refund | Revision or dispute; funds stay held until resolved; refund, release or split | The deposit's fate depends on the terms; the balance unpaid | As B, for each milestone; unfunded work isn't at risk | As per the tier |
| **Business unresponsive** | Professional unpaid: **the core risk** | Release after a review window or claim, per the escrow rules | The balance is at risk | As B | As per the tier |
| **Professional unresponsive** | Nothing paid, nothing lost | Refund to the business after the deadline, per the escrow rules | The deposit may be lost to the business | Refund of unstarted milestones | As per the tier |
| **Refunds and chargebacks** | Refund through the processor; a card chargeback after a split needs recovery (register 7) | Before release: refund from escrow. After release: recovery only. Card-funded escrow carries chargeback risk; prefer bank-transfer funding. | Mixed | Large refunds of unspent funds | Mixed |
| **Dispute responsibility** | Kintovo process + terms; no money to hold | **Must be decided by the escrow provider or an independent party under the escrow agreement**, not by Kintovo (see 16 §3.1) | Kintovo process | As B | As per the tier |
| **Provider and legal dependencies** | Split approval (Paystack or Flutterwave); counsel on Kintovo's role | An escrow provider with confirmed authority and custody; counsel on the escrow agreement and Kintovo's role | As A, plus deposit terms | As B, plus larger sums held for longer | All of the above |
| **Customer experience** | Easiest for the business; worst for the professional | One funding step per milestone; strong trust signal on both sides | Moderate | Heavy cash burden for the business; deters large projects | More complex to explain |
| **Advantages** | Simple; no funds held; built on Stage 4 work | **Removes non-payment risk on funded work**; the professional starts with confidence; disputes are about held money, not chasing debt | Reduces risk by the deposit's share | Maximum assurance for the professional | Can match protection to risk |
| **Disadvantages** | **Professional bears all non-payment risk**; no leverage after approval | Escrow fee; one more provider; the provider's authority is not yet verified; funding friction | 70% (say) still exposed; deposits are hard to safeguard unless escrowed | Business cash locked up; bigger refund and custody exposure; deters adoption | Complexity; fairness questions |
| **Technical complexity** | Medium | Medium to high (escrow adapter, funding gate, release instructions, reconciliation of held funds) | Medium | Like B, with larger balances | Highest |
| **Pilot suitability** | Possible, but leaves the founder's main concern unsolved | **Recommended, conditional** on a provider passing due diligence (16 §5) | Fallback if no escrow provider qualifies | Not recommended | Later, after data |

### 2.3 How much risk Model C removes

A deposit of *d*% removes exactly *d*% of the milestone's non-payment risk, and only if the deposit itself is safe:
- If the deposit goes straight to the professional, it protects them, but the business has no protection if the work isn't delivered.
- If it is held by Kintovo, it breaks the no-custody rule.

The remaining (100 − *d*)% stays exposed in exactly the same way as Model A. Model C is a **partial mitigation, not a fix**.

### 2.4 Recommendation (proposal, not a decision)

**Recommend: Model B, third-party milestone escrow funded one milestone at a time, as the preferred model.**
- **Fallback:** Model C (a deposit held in escrow, the rest after approval) if no escrow provider passes due diligence in time.
- **Not recommended:** Model D (it locks up the business's cash and enlarges custody exposure).
- **Model E:** after the pilot produces payment-behaviour data.

**Assumptions behind the recommendation:**
1. At least one Nigerian escrow provider confirms in writing:
   - that its funds are held by an authorised institution in a trust or segregated account;
   - per-milestone escrows;
   - releases to the professional's own bank account;
   - that **disputes are decided by the provider or an independent party, not by Kintovo**.

   **None has confirmed this yet** (16 §4).
2. Counsel confirms that Kintovo can act as the platform and instruction channel without being treated as holding or controlling third-party funds.
3. The escrow fee stays near the public rates found (about 2%, with a cap), and bank-transfer funding is free or cheap (17).
4. The pilot is NGN only, with a small number of selected businesses.
5. Businesses accept funding before work. This must be tested in customer interviews, alongside the commission rate.

**If assumption 1 or 2 fails, Model B can't be used.** Model C (escrowed deposit) or Model A with stronger mitigations remain:
- a payment record shown on business profiles;
- limits for new businesses;
- pausing work after a missed payment.

## 3. Transaction lifecycle under Model B

| Step | Event | Milestone status (existing) | Funding status (proposed, on the obligation) |
|---|---|---|---|
| 1 | Agreement version accepted; fee rate snapshotted (decision 1a) | `NOT_STARTED` | `NOT_FUNDED` |
| 2 | Business asked to fund milestone *n* (milestone + Kintovo fee + disclosed charges) | `NOT_STARTED` | `FUNDING_REQUESTED` |
| 3 | Provider confirms funds received and secured (status query, not redirect) | `NOT_STARTED` → work may start | `FUNDED_IN_ESCROW` |
| 4 | Professional submits | `SUBMITTED` / `IN_REVIEW` | `FUNDED_IN_ESCROW` |
| 5a | Business approves → Kintovo sends a release instruction | `APPROVED` | `RELEASE_REQUESTED` → `RELEASED` → `PAID_TO_PROFESSIONAL` |
| 5b | Business silent past the review window → release per the escrow rules | `APPROVED` (by timeout, recorded as such) | as 5a |
| 5c | Dispute opened | `DISPUTED` | `ON_HOLD_DISPUTE` (funds stay in escrow); the provider or an independent party decides |
| 5d | Resolution | — | `RELEASED`, `REFUNDED` or `PARTIALLY_REFUNDED` |
| 6 | Kintovo's fee settles to Kintovo on release, never earlier | — | ledger `PLATFORM_REVENUE` |

**Notes:**
- `FUNDED_IN_ESCROW` replaces "payment pending" as the condition for starting work. The workspace must not let a professional start an unfunded milestone without a clear warning.
- Kintovo's fee is earned **on release**, not on funding. That matches decision C, a fee per completed milestone. A refund before release returns Kintovo's fee too.
- The DR-001 §4 payment statuses still apply for Model A or C flows. The funding statuses above add the escrow states.

## 4. KYC and KYB, staged

### 4.1 Stages

| Stage | What the user can do | Verification required | Rationale |
|---|---|---|---|
| **1. Basic registration** | Register, sign in, create a business, professional or creator profile, browse, discover opportunities, prepare briefs, message | Email verification (exists); phone optional; no identity documents | Data minimisation (NDPA): no financial identity is needed to browse. Counsel to confirm nothing more is legally required at this stage. |
| **2. Financial activation**: business | Fund milestones, accept agreements with payment obligations | **KYB:** registration (CAC), directors, beneficial owners (as the provider and counsel require), authorised signatory; sanctions and PEP screening | The payer of funds; AML duty to know who pays |
| **2. Financial activation**: professional or creator | Accept funded work, receive releases | **KYC:** name, BVN or NIN check (per the provider's tier rules), liveness if the provider requires it; **bank-account ownership** (name match to the verified identity); sanctions and PEP screening | The payee; prevents paying to someone else's account |
| **Ongoing** | All financial actions | Re-screening; re-verification on bank-detail change (the existing withdrawal review delay is a model); monitoring (velocity, unusual amounts, round-tripping between linked accounts) | Ongoing AML/CFT duties |

**Who does what:**
- **The regulated partner** (escrow provider or processor) performs the KYC/KYB its licence requires on its own customers.
- **Kintovo keeps its own duties.** Outsourcing doesn't remove them:
  - knowing its users;
  - sanctions and PEP screening before enabling payments;
  - monitoring its marketplace;
  - keeping records;
  - reporting suspicious activity where it is a reporting entity;
  - possible SCUML registration as a designated non-financial business.

  Counsel must confirm which apply (06 §3, question 8).
- **Kintovo should rely on the partner's verification result** (a reference and status), not repeat it, where the partner contract allows reliance.

### 4.2 Verification statuses and what each permits

Today the database has `NOT_STARTED`, `IN_REVIEW`, `VERIFIED`, `REJECTED` and `EXPIRED` on profiles, for trust reviews. Financial verification should be **a separate record per user and per organisation**, not reuse the profile trust badge.

| Status | Browse and profile | Accept an agreement | Fund a milestone (business) | Start funded work (professional) | Receive a release | Change bank details |
|---|---|---|---|---|---|---|
| `NOT_STARTED` | Yes | Yes, without payment terms (draft only) | No | No | No | No |
| `PENDING` | Yes | Yes (draft) | No | No | No | No |
| `VERIFIED` | Yes | Yes | Yes | Yes | Yes | Yes, with a re-check and a cooling-off delay |
| `REQUIRES_REVIEW` | Yes | Existing agreements continue | No new funding | Can continue already-funded work | **Held** until review | No |
| `RESTRICTED` (sanctions hit, fraud signal, provider instruction) | Limited | No | No | No | **Held**; release only on the provider's or counsel's instruction | No |
| `REJECTED` | Yes | No | No | No | No | No |
| `EXPIRED` (document or review expiry) | Yes | Existing agreements continue | No new funding | Can finish funded work | Yes, if the bank account is still verified | No |

**Principle:** a status change never takes money from anyone. It only stops new financial actions. Money already in escrow follows the escrow rules and the provider's instructions.

### 4.3 Identity data protection

- **Minimise:**
  - store the provider's verification **reference, status, date, level and the fields needed for matching** (legal name, date of birth if required, the last 4 digits of BVN or NIN at most);
  - **don't store ID document images** when the provider holds them.

  Today Kintovo accepts `IDENTITY_EVIDENCE` uploads for trust reviews (with access logged). Financial KYC should **not** extend that. Use the partner's hosted verification instead.
- **Restrict:** a separate access role for compliance staff; every view audit-logged. The `IDENTITY_EVIDENCE_ACCESSED` pattern already exists.
- **Encrypt:** sensitive identifiers encrypted at field level, as bank account numbers already are (`accountNumberCipher`, `accountNumberLast4`); keys outside the database.
- **Audit:** every status change records the actor, the provider reference and the reason code.
- **Retain:** financial and KYC records for the period counsel confirms (the Money Laundering Act suggests at least 5 years, per summaries; register 18). Delete or anonymise the rest on schedule (the housekeeping job exists).
- **Failures:** show users a generic outcome ("we couldn't verify; try again or contact support"); keep detailed reasons internal; never reveal sanctions-screening matches to the user.
- **NDPA:**
  - a DPIA before launch;
  - a lawful basis per purpose (legal obligation for AML; contract for payments);
  - cross-border transfer terms for any foreign provider;
  - a privacy notice update;
  - check registration duties.

  Counsel: 06 §3, question 9.

## 5. Currency accounts

### 5.1 The options

| | **A. Dedicated NGN account per verified user** | **B. USD, GBP, EUR receiving details** | **C. Multi-currency spendable balances** | **D. No user wallets: pay through provider channels, paid out to the user's own bank** |
|---|---|---|---|---|
| What it is | A virtual NUBAN issued by a partner (for example Paystack DVA), mapped to the user | Virtual accounts or collection references from a partner (for example Fincra); some are real named accounts at a partner bank, others are pooled references | Balances that users hold, spend and convert | Checkout or bank transfer per milestone; release to a verified bank account |
| Legal owner of the account | Usually the **merchant's** collection account, with a sub-reference per customer. Paystack DVAs settle to the merchant. | Depends on the provider: a named individual account at the partner, or the merchant's account | Whoever issues the stored value; requires an e-money or banking licence | The user's own bank account; the escrow or processor holds only in transit |
| Balances and safeguarding | Inflows settle to the merchant, so **Kintovo would receive third-party money** unless it is routed straight into escrow | As A, in foreign currency | Full custody and safeguarding duties | None held by Kintovo |
| Currency conversion | n/a | Often converts to NGN on arrival (Paga), or holds in currency (Fincra, limited) | Kintovo-facing FX, spreads, reconciliation | Only at payout or collection, quoted |
| Limits and restrictions | Consent required; business category rules; BVN validation for financial services (Paystack, D\*) | Fincra: 10,000 USD/GBP monthly per account (D\*); purpose restrictions | Licence capital and safeguarding | Provider limits only |
| Fees | Inflow fees per transfer | Inflow and FX fees, spreads | Highest | Processing or escrow fee per milestone |
| KYC/KYB | Per user, by the partner | Strict; per user | Strictest | Per funding party and payee |
| Regulatory permission | Collecting into the merchant's account = collecting on behalf of others (counsel) | FX rules; IMTO or bank partner | **Kintovo can't offer this without a licence** | Lowest |
| API availability | Yes (Paystack, Flutterwave, Paga) | Yes (Fincra; others to confirm) | Partner-dependent | Yes |
| Operational complexity | Medium | High | Very high | **Lowest** |

### 5.2 Recommendation (proposal)

- **Launch: Option D** (no wallets). Businesses fund milestones into escrow by bank transfer or card through the escrow provider's channel. Professionals receive releases into their **own verified bank account**.
  - This meets "every user has a Kintovo account" (a platform account) without Kintovo issuing financial accounts.
  - It is also the only option that needs no new licence analysis beyond the escrow question.
- **Phase 2: Option A for businesses only, if useful.** A dedicated NGN funding reference per business, **only if it pays directly into escrow, not into Kintovo's account**. Needs the escrow provider's confirmation.
- **Phase 3: Option B (receiving details for foreign businesses paying in USD, GBP or EUR), only after:**
  - written provider capability for Kintovo's model;
  - counsel on FX;
  - an escrow route for foreign-currency funding.
- **Excluded: Option C** (spendable multi-currency balances). It would make Kintovo, or its partner on Kintovo's behalf, a stored-value operator, which is outside DR-001's no-custody principle and requires licensing.

**Kintovo must not promise four-currency accounts** until the conditions above are met. Contract currencies (the currency an agreement is priced in) can stay NGN, USD, GBP and EUR in the product, as today. That is a different thing from offering accounts.

## 6. Revenue model (summary; detail in `17`)

- **Launch:** **free to join** for businesses, professionals and creators. No subscription.
- **Revenue:** the configurable business-paid platform fee (DR-001 B and C), **earned when a funded milestone is released** (or, under Model A, when it's paid).
- **Later, optional:** business subscriptions (seats, reporting, procurement, integrations, possibly reduced fees). Optional productivity tools for professionals and creators.
- **Never charged:** applying for work, receiving agreed pay, or withdrawing money.
- **When to revisit subscriptions:** when the conditions in `17` §5 are met.
