# Escrow and provider assessment (3 December 2026)

**Status:** research only.
- No provider was contacted, no application was made, and no terms were accepted.
- **No provider is approved.** Being able to *create an escrow transaction* through an API is not the same as being *legally permitted* to run Kintovo's marketplace through it. Only a provider's written confirmation and counsel's advice can establish the second.

**Retrieval:** everything below was retrieved on **3 December 2026** unless a different date is given.

**Evidence levels:**

| Code | Meaning |
|---|---|
| **D** | The provider's own documentation or terms, read directly |
| **D\*** | A search summary of the provider's official pages; the page itself refused automated access |
| **M** | The provider's marketing or self-description (website, blog), not independently verified |
| **N** | A news article. Marked "partner content" when the article is sponsored or company-supplied. |
| **L** | A law firm's article (not advice to Kintovo) |
| **—** | Not stated in anything read |

## 1. What "escrow" means here, and what it doesn't

The founder's concern is that a professional finishes approved work and the business never pays. Only arrangements where **the money is secured by a third party before work starts** address that. Five arrangements are often confused:

| Arrangement | Who legally holds the money | Release controlled by | Does it protect the professional against non-payment? | Notes |
|---|---|---|---|---|
| **Genuine third-party escrow** | A regulated institution (a bank, or a licensed escrow agent) holds the funds in a segregated or trust account, under an escrow agreement with the buyer and seller | The agreed conditions (buyer acceptance, timeout, dispute outcome), applied by the escrow agent | **Yes**, once funds are confirmed received | Kintovo never holds or controls the money. It may send *instructions* that the agreement allows. |
| Payment split (Paystack, Flutterwave) | The processor, briefly, then each party's bank | Automatic, on the settlement cycle | **No.** It only routes money the business has already chosen to pay. | This is Model A's settlement method (DR-001). |
| Delayed or manual settlement (Paystack `settlement_schedule: manual`, D\*) | The processor holds the *merchant's* (Kintovo's) settlement | The merchant (Kintovo) | Partly, but **Kintovo controls release**, which makes Kintovo the de-facto custodian | Counsel flagged as possibly escrow-like or custody (audit §4a, register 17) |
| Provider reserve (Flutterwave 10% rolling reserve, T) | The provider, as security against the merchant's risk | The provider | **No.** It protects the provider, not the professional. | Can also delay Kintovo's own money |
| Ordinary sub-accounts or wallets (Paga sub-accounts, D) | The merchant (Kintovo) is the "legal owner" | The merchant | Only by Kintovo holding the money, which DR-001 rules out | The current Sandbox wallet model (decision 14) |

**The test for any "escrow" offer:**
1. Who is the legal holder of the funds?
2. Is that holder authorised to hold third-party money?
3. Are the funds segregated from the escrow company's own money?
4. Who decides releases and disputes?
5. Where does the money go on release or refund: the person's own bank account, or a balance on the provider's platform?

## 2. Regulatory backdrop (Nigeria)

- **No escrow-specific licence regime was found for fiat escrow.**
  - A June 2024 law-firm article: "There are no specific laws yet regulating escrow service providers in Nigeria". It says they operate under CBN rules generally, including the Consumer Protection Regulation 2019 (L: [Legal500 / Pavestones, 4 June 2024](https://www.legal500.com/intelligence/nigeria/finance-and-banking/the-emergence-of-escrow-payments-in-e-commerce-transactions-in-nigeria)).
  - The same article says fintechs "are not licensed to hold customers funds directly" and use bank partners.
  - A March 2026 consumer guide says the same: there is no escrow licence; providers sit under the payment service provider framework (low-confidence blog: [marketplace.ng](https://www.marketplace.ng/blog/escrow-payments-in-nigeria-the-ultimate-guide-to-safe-online-transactions)).
  - **Counsel must confirm the current position.** This research didn't check for any CBN circular on escrow after June 2024.
- **Virtual assets are different.** The CBN Regulations for the Operations of Non-Security Virtual Assets (5 November 2026) bring platforms that "provide escrow or transaction safeguards" for virtual-asset P2P trades into scope (law-firm and news summaries). This concerns **crypto (USDT) only**, not naira milestone escrow. It reinforces keeping USDT out of the pilot.
- **Practical consequence:** "the funds are at a CBN-licensed bank" is the strongest claim most Nigerian escrow startups make. It doesn't establish that the escrow company itself is authorised, or that the funds are held in trust for the buyer and seller rather than in the company's pooled account. **Both need the provider's written confirmation, and counsel's review of the escrow agreement and the bank arrangement.**

## 3. Provider findings

### 3.1 Payluk (raised by the founder)

| # | Question | Finding | Evidence |
|---|---|---|---|
| 1 | Genuine escrow product? | Yes, an escrow product exists: standard escrow, milestone escrow, and "Vault" (pooled). Whether it is legally escrow (trust and segregation) isn't stated. | D: [docs.payluk.ng](https://docs.payluk.ng/) |
| 2 | Legal entity holding funds | Funds are held "with a CBN-licensed partner bank, Safe Haven Microfinance Bank" (help centre). The homepage says "partner banks" (plural, unnamed). Payluk's own company name and RC number: **—**. | M: [payluk.ng/help](https://payluk.ng/help), [payluk.ng](https://payluk.ng/) |
| 3 | Safeguarded by a regulated institution? | Claimed: Safe Haven MFB. Trust or segregated status: **—** | M |
| 4 | Authorisations | Payluk says it is "a registered Nigerian company" and operates "in line with the relevant regulations". **No licence of its own is stated.** Terms and privacy policy are dated December 2024 and may be stale. | M; T: [terms](https://payluk.ng/terms-and-conditions) |
| 5 | Milestones funded separately? | **No, not as one product.** "A milestone escrow holds the full amount upfront and releases it in parts" (2–10 milestones). That is full prefunding (Model D). Per-milestone funding (Model B) needs a **separate standard escrow per milestone**. | D: [milestone-escrows](https://docs.payluk.ng/concepts/milestone-escrows.md) |
| 6 | Release on delivery and approval? | Yes: the buyer confirms. Or the seller "can call Claim funds" one day after the delivery window if the buyer hasn't confirmed. Whether a claim needs approval is unclear (an `approvedClaimBy` field exists). | D: [escrow-lifecycle](https://docs.payluk.ng/concepts/escrow-lifecycle.md) |
| 7 | Review or dispute period | No separate inspection window. Delivery window set per escrow (1–365 days). | D |
| 8 | Unresponsive buyer | No auto-release. The seller claims funds one day after the window. | D |
| 9 | Partial release and refunds | Per milestone. A dispute can end `REFUNDED`, `COMPLETED` or `SPLIT` (amounts must sum exactly). | D: [dispute-resolution](https://docs.payluk.ng/concepts/dispute-resolution.md) |
| 10 | Multiple payees | Each milestone can name a different beneficiary customer | D |
| 11 | Platform fee separately | Yes: the merchant's commission is "paid into your merchant wallet as a commission transaction" on completion. **But the public fee cap of ₦10,000 per escrow includes the merchant's commission**, "unless agreed otherwise". | D: [fees-and-settlement](https://docs.payluk.ng/concepts/fees-and-settlement.md), [payluk.ng/fees](https://payluk.ng/fees) |
| 12 | Refunds and chargebacks | Refunds go to "the buyer's main balance": "It does not go back to their card or bank account." Chargebacks: **—**. Payluk's liability is capped at the fees paid in the last 12 months (terms). | D, T |
| 13 | Foreign currency | "USD isn't supported yet." NGN plus cNGN (a naira stablecoin on BNB Smart Chain). | D: help |
| 14 | API, webhooks, signatures, idempotency | Bearer secret key; sandbox (staging API). Webhooks are signed with `x-payluk-signature`, HMAC-SHA512 of the raw body, keyed with the **API secret key**. There is no separate webhook secret and no signed timestamp. Up to 3 retries. API idempotency keys: **—** (de-duplication advised on reference or id). IP allow-listing mentioned. | D: [webhooks](https://docs.payluk.ng/concepts/webhooks.md) |
| 15 | Pricing | Merchant escrow 2%, capped at ₦10,000 including commission unless agreed. Bank-transfer funding free. Card top-up 1.5% + ₦100 above ₦2,500. Withdrawals (minimum ₦1,000): ₦10 up to ₦5,000; ₦100 for ₦5,001–50,000; ₦50 above ₦50,000; plus 7.5% VAT. Escrow minimum ₦1,000. | D: [payluk.ng/fees](https://payluk.ng/fees) |
| 16 | Marketplace eligibility | Merchants "submit business documents for approval". Per-customer KYC for merchant-created customers: **—** (the create-customer call takes name, email and phone only). | D, M |

**Disputes, a critical point:** for API (merchant) escrows, "Payluk does not resolve disputes between your customers. You, the merchant, handle and settle every dispute". The merchant is the "super-admin account that arbitrates and releases the held funds" (D).
- The terms say instead that the "Payluk team reviews all evidence" (T, 2024).
- Under the docs, **Kintovo would decide where escrowed money goes**. That puts Kintovo in control of third-party funds in substance, even though a bank holds them: exactly the question counsel must answer (06 §3, questions 1–4).

**Stored value, a critical point:** each customer has a Payluk wallet with a `mainBalance` (spendable) and an `escrowBalance` (D).
- Released money lands in the professional's Payluk balance first, and is then withdrawn.
- Refunds go to the business's Payluk balance, not back to its card or bank.
- So Payluk operates customer balances (stored value) as part of the flow. Whether Payluk is authorised to do so is not stated.

**Assessment:**
- Technically the closest fit found: milestone-level escrows, NGN, signed webhooks, sandbox, merchant commission, a public fee cap.
- **Not usable without written answers on:**
  - Payluk's own authorisation;
  - trust and segregation at Safe Haven MFB;
  - who decides disputes (the docs and the terms conflict);
  - the stored-value balances;
  - lifting the fee cap for Kintovo's commission;
  - API idempotency;
  - a separate webhook signing secret.

### 3.2 EscrowPay

| Question | Finding | Evidence |
|---|---|---|
| Product | Escrow for e-commerce (WhatsApp-native). "EscrowPay Services" went live on 20 October 2026 for jobs paid in stages. An API "lets marketplaces and online stores build conditional settlement" (August 2026). | N, partner content: [Nairametrics, 21 Oct 2026](https://nairametrics.com/2026/10/21/escrowpay-launches-escrowpay-services-so-freelancers-and-contractors-can-get-paid-in-stages/); [Techpoint, 25 Jun 2026](https://techpoint.africa/brandpress/escrowpay-launches-whatsapp-native-escrow/) |
| Who holds funds | "an account held by Rubies MFB, a CBN licensed microfinance bank"; "never held by EscrowPay". Own licence: **—** | N, partner content |
| Disputes | "the rest of the job is paused while EscrowPay's team reviews the evidence" | N, partner content |
| Fees | "10% of the job, split equally": 5% client and 5% provider per milestone, each capped at ₦50,000 per project | N, partner content |
| Currencies | NGN only (phase one) | N |
| API details, signatures, idempotency | **—** (not read) | — |

**Assessment:**
- Milestone-for-services is close to Kintovo's use case, and the provider decides disputes, which is better for Kintovo's neutrality.
- **The 10% fee is the problem.** Added to Kintovo's commission, it makes the platform expensive (see `17-commercial-economics`). Its 5% provider-side fee would reduce the professional's pay unless the business pays both halves (decision B).
- All evidence is company-supplied. Its docs, terms and licence position are unread.

### 3.3 Payscrow

| Question | Finding | Evidence |
|---|---|---|
| Entity | "PayScrow is a service of Ewossy Services Ltd. RC 1310657" | M: [payscrow.net](https://payscrow.net/) |
| Who holds funds | "Every naira in escrow is held in an account at a CBN-licensed Deposit Money Bank" (bank not named). "We are not a wallet, not a bank." | M |
| Milestones | Listed as a product ("Break large projects into stages"). Live status not explicit. | M |
| API | Marketplace API with sandbox keys, webhooks and settlement; API reference at `/Home/MarketPlaceApiDoc` (not read) | M |
| Disputes | "Either side can raise a dispute before funds are released"; evidence reviewed against the recorded terms. Decider and timeline: **—** | M |
| Fees | "2% + ₦100" per transaction, paid by buyer, seller or split. The minimum transaction conflicts on the site (₦0 vs ₦1,000). | M |
| Currencies | NGN | M |

**Assessment:**
- Names its legal entity and claims a deposit money bank custodian, which is a stronger claim than an MFB.
- It explicitly says it is not a wallet, which avoids Payluk's stored-value issue if true.
- Worth a written questionnaire. Its API docs, terms and dispute rules are unread.

### 3.4 Others found

| Provider | Finding | Suitability |
|---|---|---|
| **Vesicash** (Vesicash Innovative Technologies Ltd) | The terms say: "we will not accept any funding for a payment transaction split into staged or part funding" (milestones need full upfront payment). The homepage now leads with "Merchant of Record API". Bank: "a commercial bank", not named. Licence: **—**. The terms page contains development links (`localhost`). (M, T: [vesicash.com](https://vesicash.com/)) | Low: no per-milestone funding; product focus has changed |
| **AtaraPay** | Funds held "with a licensed Nigerian Bank" (not named), and "insured by Consolidated Hallmark Insurance PLC". Fee 1.5%, minimum ₦500, cap ₦2,000. Buyers must accept or reject within 48 hours. Mediation, then negotiation, then arbitration. Milestones: **—**. Integrations are e-commerce plugins. (M, T: [atarapay.com](https://www.atarapay.com/)) | Low to medium: goods-oriented; no milestone or marketplace API evidence; insurance isn't a licence |
| **PaySureFy** | "non-custodial model"; "regulated banking and payment partners" (unnamed); API planned, not live (N: [BusinessDay, 24 Jul 2026](https://businessday.ng/?p=1165760)) | Not yet: no API |
| **Vahlid** | 2021 article only; milestones mentioned; no current evidence (N, 7 Sep 2021) | Not assessed further |
| **Escrow.com** | Licensed escrow and money-transmitter entities (US states, Australian AFS licence 501215, Canadian MSB); funds "kept in trust". Milestones exist but the "Buyer will be asked to make a full payment" upfront. Inspection period 1–30 days, then **auto-acceptance**. Standard fee 2.6% with a $50 minimum under $5,000. **Nigeria is on the list of regions it does "not accept payments from or send payments to".** (D: [escrow.com](https://www.escrow.com/escrow-licenses), [not-supported regions](https://www.escrow.com/support/faqs/what-countries-regions-are-not-supported-by-escrowcom)) | **Not usable** for Nigerian parties. A useful benchmark for what licensed escrow looks like. |

### 3.5 Payment processors (Paystack, Flutterwave, Paga): no escrow product

| Provider | Escrow product? | Relevant facts | Evidence |
|---|---|---|---|
| **Paystack** | None found. Stage 4 research recorded escrow as an **ineligible** business type. | Today **every Paystack page returned HTTP 403**, so nothing was re-verified. Earlier: sub-account `settlement_schedule: manual` (D\*); local fee 1.5% + ₦100, cap ₦2,000 (not re-read). Dedicated virtual accounts: NGN, for Nigeria-registered businesses; customers of financial-services businesses must be validated with BVN and a linked bank account; requires the customer's express consent (D\*: [Paystack DVA docs](https://paystack.com/docs/payments/dedicated-virtual-accounts/)). | D\* |
| **Flutterwave** | None found. "Marketplaces" and "Stored Value Services offered as a resale or on behalf of another party" need **pre-approval**. "Payment Facilitators (unless Registered & Licensed)" are also listed. | Terms updated October 2026: Flutterwave MFB is the Nigerian settlement bank; Flutterwave "may delay, suspend, withhold or adjust settlement". Pricing: local 2% (1.4% + 0.6% platform fee), international 4.8%, plus 7.5% VAT on fees. Transfers ₦10/25/50. Stamp duty ₦50 above ₦10,000. Split docs (13 Sep 2026): by default "your customers bear the transaction charges"; marketplace disputes and chargebacks "will be logged against your account". | D: [terms](https://flutterwave.com/ng/terms), [pricing](https://flutterwave.com/ng/pricing), [split payments](https://developer.flutterwave.com/docs/split-payments) |
| **Paga** | None found | Sub-accounts are owned by the merchant (Stage 4, D) | D (Stage 4) |

## 4. Comparison of candidate escrow providers

| | Payluk | EscrowPay | Payscrow | Escrow.com |
|---|---|---|---|---|
| Funds holder named | Safe Haven MFB (M) | Rubies MFB (N) | A DMB, unnamed (M) | Trust accounts (D) |
| Provider's own authorisation stated | No | No | No | Yes (US, AU, CA) |
| Per-milestone funding | Yes, one escrow per milestone | Yes, staged jobs (N) | Listed (M) | No (full upfront) |
| Who decides disputes | **Merchant (Kintovo)** per docs; Payluk per terms | EscrowPay team (N) | — | Parties, then arbitration |
| Funds pass through provider balances | **Yes** (wallets) | — | "Not a wallet" (M) | No |
| Platform commission | Yes, within the cap | — | — | Broker fee (not for milestones) |
| Public price | 2%, cap ₦10,000 incl. commission | 10%, split 5/5 | 2% + ₦100 | 2.6%, $50 minimum |
| Nigeria usable | Yes | Yes | Yes | **No** |
| Docs read directly | Yes | No | Partly | Yes |

**Shortlist for written questionnaires, not approval: Payluk, Payscrow and EscrowPay.** None can be selected until the answers in §5 and counsel's review are in hand.

## 5. Written confirmations required from any escrow provider

On top of the 18 common questions in `08` §3:
1. **Authorisation:** Your company's legal name, RC number and every CBN licence or approval you hold. If none, the legal basis on which you hold or direct third-party funds.
2. **Custody:**
   - the bank or institution holding escrowed funds;
   - the account type (trust, escrow or segregated client account);
   - whether the funds are protected from your creditors and from Kintovo's;
   - a copy of the escrow or trust agreement.
3. **Contract parties:** Is the escrow agreement between the business and the professional, with the provider as agent? What is Kintovo's role in that agreement?
4. **Per-milestone escrows:** Can each milestone be a separate escrow, funded only when the professional is about to start it?
5. **Release rules:**
   - acceptance by the business;
   - a review window;
   - what happens when the business is unresponsive (auto-release or claim);
   - what happens when the professional is unresponsive (refund after deadline).
6. **Dispute decisions:** Who decides, on what evidence, and within what timeline? **Can the provider or an independent party decide, rather than Kintovo?**
7. **Refund destination:** Can refunds go back to the original payment method or bank account, not a provider wallet?
8. **Payout destination:** Can releases go directly to the professional's verified bank account, without a stored balance?
9. **Kintovo's fee:** Can Kintovo's commission be collected in the same payment and settled to Kintovo separately, **outside any fee cap**?
10. **KYC split:** Which KYC and KYB does the provider perform on businesses and professionals? Which records can Kintovo rely on, and which must Kintovo keep itself?
11. **Technical:**
    - idempotency keys on create and release;
    - a dedicated webhook signing secret with a timestamp;
    - a status-query endpoint;
    - settlement and reconciliation reports;
    - sandbox parity.
12. **Commercial:** a negotiated fee for marketplace volume; minimums; chargeback liability on card funding; insolvency arrangements.

## 6. Foreign-currency receiving accounts (evidence for `15` §5)

| Provider | Finding | Evidence |
|---|---|---|
| **Fincra** | Issues USD, GBP and EUR virtual accounts through an API. Corporate accounts for registered businesses; individual accounts "not suitable for business use". The docs conflict on USD corporate availability. "Monthly limit per virtual account is 10,000 USD/GBP." A business registered in Nigeria is accepted. KYC required. | D\*: [Fincra docs](https://docs.fincra.com/docs/fincra-virtual-accounts) |
| **Paga** | USD by ACH, wire or SWIFT, **settled as NGN** | D (Stage 4, `05`) |
| **Paystack** | USD card collection settles to a Zenith USD domiciliary account | D\* (Stage 4) |
| **Raenest, Grey** | Consumer and freelancer foreign accounts. A comparison site claims an IMTO licence for Raenest. | Low confidence: comparison sites only |

None of these is confirmed for Kintovo's model. Each is a candidate for a written questionnaire **after** the NGN pilot.
