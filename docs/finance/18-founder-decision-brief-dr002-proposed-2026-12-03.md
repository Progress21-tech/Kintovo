# DR-002 (proposed): revised financial model, founder decision brief (3 December 2026)

**Status: APPROVED (3 December 2026).** The founder approved option A in all 15 decisions below, explicitly in the conversation; the formal record is `20-dr002-founder-decisions-2026-12-03.md`. The text below is kept as proposed, with each approval block completed.

~~**Status: PROPOSED. Nothing in this document is approved.**~~
- A decision exists only when the founder ticks an option and signs and dates its block.
- Signing this brief **doesn't authorise real payment processing.** Live payments need the Stage 5D gates in `19-stage5-revised-plan-2026-12-03.md`: written provider approval, counsel's advice, tests, reconciliation, a security review, and a separate founder approval.

**Supporting documents:**
- `15-revised-financial-product-model-2026-12-03.md` (models, lifecycle, KYC, currencies);
- `16-escrow-and-provider-assessment-2026-12-03.md` (evidence);
- `17-commercial-economics-2026-12-03.md` (numbers).

## 1. Record status

| Category | Items |
|---|---|
| **Previously approved** (DR-001, 2 Dec 2026; history preserved, not edited) | **A.** Pay per approved milestone. **B.** The business pays Kintovo's platform fee, on top. **C.** A configurable percentage fee per milestone; rate not decided. |
| **Earlier recommendations awaiting signature** (`13`, 3 Dec) | 1a, 1b, 3, 10, 14, 16 and the C process. **None signed.** |
| **New recommendations in this brief** | Decisions 1–15 below |
| **Would supersede or amend if signed** | DR-001 **A**: the payment *trigger* changes (decisions 1 and 2). Brief `13` decision **16**: funding timing for campaigns (decision 10 below). Brief `13` decision **14**: unchanged in substance, reinforced. |
| **Outstanding provider dependencies** | Written answers from escrow candidates (Payluk, Payscrow, EscrowPay) on authority, custody, dispute decider, refund destination, commission and fee cap (16 §5). Paystack and Flutterwave questionnaires (`08`). |
| **Outstanding legal dependencies** | Counsel on Kintovo's role under escrow; whether a provider's merchant-arbitrated dispute makes Kintovo a controller of funds; KYC reliance; VAT; NDPA; FX (06 §3, plus §4 below). |

## 2. How the revised model affects earlier decisions

| Decision | Effect of the revised model | Proposed treatment |
|---|---|---|
| DR-001 A: pay per approved milestone | The trigger changes: fund **before** work into third-party escrow; release on approval | **Amend** (decisions 1 and 2). History kept. |
| DR-001 B: business pays the fee | Unchanged | **Keep** |
| DR-001 C: % fee, configurable | Unchanged. The fee is earned **on release**. | **Keep** (clarified) |
| 1a: rate snapshot at acceptance | Unchanged; works the same with escrow | **Keep the recommendation** (still unsigned) |
| 1b: rate on amended milestones | Unchanged. A change request after funding also needs an escrow top-up or partial refund. | **Keep the recommendation**, with that note |
| 3: fee basis and rounding | Unchanged. The basis excludes escrow and provider charges. | **Keep the recommendation** |
| 4: who bears provider fees | Now includes escrow fees | **Superseded by decision 3** below |
| 10: creator fee | Unchanged in principle | **Keep**; scope set by decision 10 below |
| 14: retire the Paga wallet | Reinforced: escrow replaces any need for wallets | **Keep the recommendation** |
| 16: campaign funding per obligation | Escrow raises the option of funding fixed creator fees before publication | **Amend** (decision 10 below) |
| C: actual percentage | The economics now include escrow (17) | **Keep the process** (decision 11 below); no rate chosen |

## 3. Decisions

### Decision 1: must milestone funding happen before work begins?

- **Exact question:** Must a business fund each milestone before the professional starts work on it?
- **Why it matters:** this is the only way to remove the risk the founder raised: approved work that is never paid.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Yes, for every milestone** (funded by the business, held by a third party) | Removes non-payment risk on funded work; simple rule | Funding friction; requires an escrow provider |
| B. Yes, but only a deposit (Model C) | Lighter for the business | Leaves most of the milestone exposed (15 §2.3) |
| C. No (keep DR-001 A) | No escrow needed | The founder's concern remains |

- **Recommendation: A**, conditional on decision 2 finding a qualified provider. Otherwise B as a fallback.
- **Financial:** an escrow fee of about 2% replaces the processing fee (17 §2.6).
- **Technical:** a funding gate before work starts; new funding statuses (15 §3).
- **Legal:** depends entirely on the provider's authority and counsel (decision 2).
- **Blocks:** the Stage 5C escrow integration and the payment-flow design in 5B. Not 5A.

> **Founder decision 1**
> - [x] A. Fund each milestone before work
> - [ ] B. Deposit only
> - [ ] C. Keep pay-after-approval (DR-001 A)
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 2: adopt third-party milestone escrow as the preferred model?

- **Exact question:** Should Kintovo adopt third-party, per-milestone escrow (Model B) as its preferred payment model, amending DR-001 A?
- **Why it matters:** it decides the Stage 5 architecture and which providers to approach.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Preferred, conditional on due diligence:** shortlist Payluk, Payscrow and EscrowPay; send the 16 §5 questions after authorisation; adopt only if a provider confirms authority, custody, independent dispute decisions and bank-account payouts, and counsel agrees | Protects professionals; keeps Kintovo out of custody | Not yet proven that any provider qualifies |
| B. Adopt now with a named provider | Faster | No provider's authority or custody is verified (16 §4). Payluk's docs make the merchant (Kintovo) the dispute decider. |
| C. Don't adopt; keep Model A | No new provider | The non-payment risk remains |

- **Recommendation: A.**
- **Financial:** 17 §2.
- **Technical:** an escrow adapter (Stage 5C).
- **Legal:** escrow agreement review; Kintovo's role; whether instruction rights amount to control (06 §3; §4 below).
- **Blocks:** Stage 5C and live escrow.

> **Founder decision 2**
> - [x] A. Preferred, conditional on due diligence
> - [ ] B. Adopt now with: ________
> - [ ] C. Don't adopt
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 3: who bears payment and escrow charges? (supersedes register item 4)

- **Exact question:** Does the business pay disclosed payment, escrow and payout charges as separate lines, or does Kintovo absorb some or all of them from its fee?
- **Why it matters:** it sets the business's total price and Kintovo's margin, and it keeps the professional's pay intact (decision B).

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. The business bears all disclosed charges** (17 §2.2) | Kintovo keeps the whole fee; transparent | More lines on the invoice; about 2% more visible cost |
| B. Kintovo absorbs them (17 §2.3) | One simple price | Kintovo loses about 20–56% of its fee on milestones of ₦200,000 or less |
| C. A negotiated integrated price, shown as one line (17 §2.4) | Simple and transparent | Needs provider agreement |
| Never: the professional bears them | — | Contradicts decision B |

- **Recommendation: A at launch.** Pursue C in provider negotiations. Revisit B for specific segments once margins are known.
- **Blocks:** live payments; invoice design in 5B.

> **Founder decision 3**
> - [x] A. The business bears the disclosed charges
> - [ ] B. Kintovo absorbs: ________
> - [ ] C. Seek integrated pricing
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 4: does every user need a dedicated NGN financial account at launch?

- **Exact question:** Should each verified user get a dedicated NGN account number (virtual account) at launch?
- **Why it matters:** it decides whether Kintovo becomes an account issuer through a partner, with the custody and "collection on behalf" questions that brings.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. No.** Every user has a Kintovo *platform* account. Businesses fund through the escrow provider's channel; professionals are paid to their own verified bank. | No custody; lowest regulatory exposure; fastest | No account number to show users |
| B. Yes, for businesses only, paying directly into escrow | A convenient funding reference | Needs provider confirmation that inflows don't land in Kintovo's account |
| C. Yes, for everyone | A "bank-like" experience | Virtual accounts settle to the merchant, so Kintovo collects third-party money; licensing questions |

- **Recommendation: A at launch.** Consider B in phase 2.
- **Blocks:** nothing in 5A; product scope for 5B.

> **Founder decision 4**
> - [x] A. No dedicated accounts at launch
> - [ ] B. Businesses only, into escrow
> - [ ] C. All users
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 5: defer USD, GBP and EUR receiving accounts?

- **Exact question:** Should foreign-currency receiving accounts be deferred until provider capability and counsel's FX advice are confirmed?
- **Why it matters:** none of the providers found has confirmed foreign-currency receiving for Kintovo's model. Fincra's docs show a 10,000 USD/GBP monthly limit per account and conflict on corporate USD (16 §6).

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Defer; pilot NGN only**; keep USD, GBP and EUR as contract currencies | No unverified promises | Foreign businesses can't pay in their currency at launch |
| B. Offer USD receiving through a partner at launch | Attracts foreign businesses | Unverified capability; FX rules; no escrow route in USD found (Payluk: "USD isn't supported yet") |

- **Recommendation: A.**
- **Blocks:** nothing in 5A.

> **Founder decision 5**
> - [x] A. Defer; NGN-only pilot
> - [ ] B. Offer at launch: ________
> - [ ] Defer the decision. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 6: exclude spendable multi-currency balances from the first release?

- **Exact question:** Should spendable balances (wallets) in any currency be excluded from the initial release?
- **Why it matters:** holding spendable balances is stored value. It needs a licence or a licensed partner holding the funds in the user's name, and it contradicts DR-001's no-custody principle.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Exclude** | Matches DR-001; avoids licensing | No wallet experience |
| B. Include through a licensed partner | User convenience | Licensing, safeguarding, FX, reconciliation; months of work |

- **Recommendation: A.** It is consistent with brief `13` decision 14 (retire the Paga wallet).
- **Blocks:** none.

> **Founder decision 6**
> - [x] A. Exclude
> - [ ] B. Include via: ________
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 7: KYC/KYB activation requirements

- **Exact question:** Should financial features stay locked until role-appropriate verification passes, with browsing and profiles open to email-verified users?
- **Why it matters:** it keeps sign-up free and light while meeting AML duties before money moves.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Staged** (15 §4): stage 1 open; stage 2 needs KYB for businesses (CAC, directors, beneficial owners, signatory) and KYC + bank-account ownership for professionals; screening for both; statuses as in 15 §4.2 | Data minimisation; adoption | Two-step experience |
| B. Full KYC at sign-up | One step | Collects identity data from people who never transact; NDPA minimisation concerns; adoption drag |

- **Recommendation: A.** Use the provider's hosted verification. Store references, not document images.
- **Legal:** counsel on Kintovo's own AML duties (SCUML and others), reliance on provider KYC, and retention (06 §3, question 8).
- **Blocks:** the KYC integration boundary in 5A (status model only); provider verification in 5B.

> **Founder decision 7**
> - [x] A. Staged activation
> - [ ] B. Full KYC at sign-up
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 8: free-to-join launch model

- **Exact question:** Should Kintovo launch free to join for businesses, professionals and creators, earning only the business-paid platform fee?
- **Why it matters:** it removes an adoption barrier while the marketplace builds liquidity.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Free to join; fee only on released milestones** | No barrier; you pay when you get value | Revenue only from transactions |
| B. Mandatory business subscription | Predictable revenue | A barrier before value is proven |

- **Recommendation: A.**
- **Blocks:** none.

> **Founder decision 8**
> - [x] A. Free to join
> - [ ] B. Subscription: ________
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 9: defer subscriptions

- **Exact question:** Should all subscriptions be deferred until the validation conditions in 17 §5 are met, and should subscriptions never gate applying for work, receiving pay or withdrawing money?
- **Why it matters:** it prevents early monetisation from harming trust, and fixes a fairness rule permanently.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Defer, with the 17 §5 conditions and the permanent fairness rule** | Clear rules | Delays secondary revenue |
| B. Optional business subscriptions at launch | Early revenue | No evidence of demand yet |

- **Recommendation: A.**
- **Blocks:** none.

> **Founder decision 9**
> - [x] A. Defer, with conditions
> - [ ] B. Launch optional business subscriptions
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 10: creator campaign payment scope (amends brief `13` decision 16)

- **Exact question:** For campaigns, should the creator's **fixed fee** be escrow-funded before the creator produces content, with **bonuses** paid per approved obligation, grouped weekly? Or should campaign payments stay out of the first pilot?

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Pilot milestones only; campaigns follow** once milestone escrow works | Smaller pilot; one flow to prove | Creators wait |
| B. Fixed fee escrowed before content; bonuses after approval, grouped weekly | Protects creators' main pay | Bonuses stay exposed to non-payment; more flows |
| C. Campaign budget prefunded in escrow | Full protection | Larger sums held; refunds of unspent budget |

- **Recommendation: A for the pilot. Then B.**
- **The fee:** brief `13` decision 10 (same method, separate setting) still applies.
- **Blocks:** campaign payments only.

> **Founder decision 10**
> - [x] A. Milestones first
> - [ ] B. Fixed fee escrowed, bonuses weekly
> - [ ] C. Prefunded budget
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 11: commission-rate research process

- **Exact question:** Should the rate be set only after interviews test 5%, 8% and 10% under the escrow model, using 17 §6, with costs and volume filled in?
- **Why it matters:** the commission drives affordability more than escrow does (17 §2.6). No rate is chosen here.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Test 5%, 8% and 10% (plus "fund before work" acceptance) with 5–10 businesses; then set the rate as DR-003** | Evidence-based | Takes 2–4 weeks |
| B. Set a provisional rate now | Faster | No evidence |

- **Recommendation: A.**
- **Blocks:** live payments only.

> **Founder decision 11**
> - [x] A. Research first. No rate selected (DR-003 later).
> - [ ] B. Provisional rate: ______%
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 12 (discovered): Kintovo must not decide escrow disputes

- **Exact question:** Should Kintovo require that disputes over escrowed money are decided by the escrow provider or an independent adjudicator under the escrow agreement, never by Kintovo alone?
- **Why it matters:** Payluk's API docs say "You, the merchant, handle and settle every dispute" (16 §3.1). If Kintovo decides where held money goes, it controls third-party funds in substance. That could undo the reason for using escrow, and it creates liability.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Required: the provider or an independent party decides.** Kintovo supplies evidence and mediates before a formal dispute. | Neutrality; clearer legal position | Narrows the provider choice |
| B. Kintovo may decide, with counsel's approval and published rules | More provider options | Legal and liability risk; perceived bias |

- **Recommendation: A**, unless counsel advises that B is lawful and acceptable.
- **Blocks:** escrow provider selection (5C).

> **Founder decision 12**
> - [x] A. Independent decision required
> - [ ] B. Kintovo may decide, subject to counsel
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 13 (discovered): refunds and releases go to bank accounts, not provider wallets

- **Exact question:** Should Kintovo require that releases go to the professional's verified bank account, and refunds to the business's original payment method or bank account, rather than to balances on the provider's platform?
- **Why it matters:** with Payluk, refunds stay "in the customer's Payluk wallet" and releases land in a Payluk balance first (16 §3.1). That is a stored-value experience the founder didn't choose, and money can be left on a third-party platform.

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Required** | Clean money flow; no balances | May exclude some providers or need custom terms |
| B. Accept provider balances with immediate auto-withdrawal | More options | Stored-value questions remain |

- **Recommendation: A.**
- **Blocks:** provider selection.

> **Founder decision 13**
> - [x] A. Required
> - [ ] B. Accept with auto-withdrawal
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 14 (discovered): release when the business is silent

- **Exact question:** After a submission, how long may a business stay silent before funds are released, and is release automatic or claimed by the professional?
- **Why it matters:** without a rule, escrow just moves the non-payment risk into "never approved". Escrow.com uses 1–30 days, then auto-acceptance. Payluk lets the seller claim one day after the delivery window (16).

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. A review window** (for example 7 days, after one reminder), then automatic release unless a dispute is opened | Protects professionals; predictable | Businesses must act within the window |
| B. The professional claims after the window; the provider verifies | More control | One more step |
| C. No timeout | Business-friendly | Funds can be stuck indefinitely |

- **Recommendation: A**, with the length set in the terms (counsel) and supported by the provider.
- **Blocks:** escrow terms and 5C.

> **Founder decision 14**
> - [x] A. Auto-release after a review window. **Duration not selected**: set only after counsel and the provider confirm the terms.
> - [ ] B. Professional claims after ____ days
> - [ ] C. No timeout
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

### Decision 15 (discovered): when Kintovo's fee is earned

- **Exact question:** Is Kintovo's fee earned only when a funded milestone is released (and refunded in full if escrow is refunded before release)?
- **Why it matters:** it fixes the revenue recognition and refund rule, and matches decision C ("per milestone completed").

| Option | Advantages | Disadvantages |
|---|---|---|
| **A. Earned on release; refunded with the escrow before release; pro-rata on split outcomes** | Fair; simple to explain | Revenue later |
| B. Earned on funding, non-refundable | Earlier revenue | Unfair when work never happens; trust cost |

- **Recommendation: A.**
- **Blocks:** ledger design in 5A (the mock flow can use A).

> **Founder decision 15**
> - [x] A. Earned on release
> - [ ] B. Earned on funding
> - [ ] Defer. Reason: ________
>
> Approved: by the founder, explicitly in the Claude Code conversation (no handwritten signature) · Date: 3 December 2026 · Record: `20-dr002-founder-decisions-2026-12-03.md`

## 4. Additional questions for counsel (on top of 06 §3)

1. Under milestone escrow, where a provider holds funds at a licensed bank and Kintovo only sends release instructions, is Kintovo collecting, holding or controlling third-party funds?
2. If the provider's terms make Kintovo the dispute decider (Payluk docs), does that change the answer? What terms would make it acceptable, if any?
3. What due diligence must Kintovo perform on an escrow provider that holds no licence of its own and relies on a partner bank? What contract protections are needed (trust declaration, insolvency remoteness, audit rights)?
4. Can Kintovo rely on the provider's KYC/KYB? What must Kintovo itself do (SCUML, NFIU reporting, screening, record-keeping)?
5. Escrow terms: review window, auto-release, refunds, chargebacks on card-funded escrow, and consumer-protection disclosure.
6. Is VAT on the platform fee due on release? How should invoices show the milestone, escrow charges and the fee?
