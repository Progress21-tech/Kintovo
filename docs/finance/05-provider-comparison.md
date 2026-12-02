# E. Payment provider comparison

Researched 2 December 2026 from each provider's official documentation, support centre, pricing and terms pages, and nothing else. Several pages could not be read (Paystack's developer docs returned HTTP 403; Flutterwave's transfers page returned 404); those cells say so.

**Legend:**
- **D** = documented by the provider;
- **C** = needs the provider's written confirmation for Kintovo's model;
- **U** = unsupported or prohibited per the provider's own terms;
- **?** = not stated in the official pages read;
- **A** = approved for Kintovo.

**No provider is approved for Kintovo. There are no A cells.** An API existing, a Sandbox account (Paga) or an application is not approval.

## 1. Summary matrix

| Criterion | Paga Engine | Paystack | Flutterwave | Busha Business |
|---|---|---|---|---|
| Nigerian registered business can onboard | D (business portal, KYC review "within two working days") | D (Nigeria-based businesses) | D (Nigerian merchant agreement) | D (KYB; "full live access requires successful business verification and approval") |
| Marketplace model allowed | C (not addressed) | C (support pages conflict: "Marketplace" eligible but listed as needing registration documents) | **C, pre-approval required**: Terms list "Marketplaces" under sub-merchant types needing pre-approval | C (not addressed) |
| Escrow / holding funds for buyer and seller | C (sub-accounts are owned by the merchant: "you remain its legal owner") | **U**: "Escrow services" are an ineligible business | C (escrow not mentioned); "Stored Value Services … on behalf of another party" need pre-approval; "Quasi-Cash or Stored Value" prohibited | ? |
| Paying professionals and creators (third parties) | D (payouts to 570+ Nigerian banks) / C (for marketplace use) | D (transfers) / C | D (payouts) / C | D (customer payouts) / C |
| **NGN** collection | D (checkout, virtual accounts, USSD, wallet) | D | D (local 2%) | D (NGN deposit) |
| **NGN** payout | D (`depositToBank`, bulk in portal) | D (transfers: NGN 10/25/50 by size) | D (NGN 10/25/50 + 7.5% VAT) | D (NGN bank payout; example fee NGN 200) |
| **USD** collection | D: ACH, wire, SWIFT; **settles as NGN** ("Must be NGN") | D: international cards; USD settlement only to a **Zenith Bank USD domiciliary account**, Nigeria-based active businesses | D: "International cards are charged and settled in your local currency by default"; USD settlement ? | D: USD deposit/withdrawal listed; ramp No |
| **USD** payout to talent | ? (IMTO fields only) | ? | C: "30+ currencies", per-currency matrix ? | D: listed as withdrawal; rails ? |
| **EUR** collection / payout | ? (not mentioned) | ? | C: "30+ currencies"; specifics ? | **? (not listed)** |
| **GBP** collection / payout | ? (IMTO example only) | ? | C: as EUR | **? (not listed)** |
| **USDT** collection / payout | ? (not mentioned) | **U**: "cryptocurrency operators" ineligible; Nigeria: "Cryptocurrency trading" unsupported | **U / pre-approval**: crypto needs pre-approval; virtual currency that "can be monetized … converted" prohibited | D: USDT on BEP20, ERC20, TRC20, Plasma, Solana (deposit and withdrawal; ramp Yes) / C (Kintovo model, CBN regime) |
| Split / sub-account settlement | Sub-accounts (ledger-held NGN balances) D | D: subaccounts, multi-split, fee-bearer options | D: percentage or flat splits; settled "based on your settlement cycle" | ? |
| Conditional / milestone release | ? | ? (no hold or release in pages read) | ? (not described) | ? |
| Refunds | D (`/refund/v2`, partial for some request types) | ? (docs not readable) | D (refund samples) | ? |
| Chargebacks | ? | ? | D: "logged against your account"; recovered from the merchant (MSA §7, §9.4) | n/a (crypto) |
| Reserve / withholding | ? | ? | D: "10% rolling reserve … 180 days" (MSA, "where applicable"); may defer settlement | ? |
| Pricing published | No rate card; fees returned per request | Support articles: international cards 3.9% (+NGN 100 for NGN); local rate on the pricing page (1.5% + NGN 100, cap NGN 2,000) **not re-read** (403) | Local 2%, international 4.8%, transfers NGN 10–50, VAT 7.5% | No schedule; fees per quote |
| Settlement time | Fee and FX "when the payment arrives" | T+1 (NGN); USD timing unconfirmed | "Next day for local payments" | "Bank transfers typically complete within minutes" |
| Sandbox | D (approval needed, about 24 h) | D (test mode; standard) | D | D (`api.sandbox.busha.so`) |
| Webhook security | SHA-512 hash over concatenated fields + key, `x-paga-hash`; **USD collection webhook: no signature documented** (Kintovo verifies by status query) | HMAC header; **re-verify from the docs** (not readable this session) | **Shared secret in `verif-hash` header**, not a body signature: weaker; must re-query the verify endpoint | HMAC-SHA256 base64 of the raw body in `x-bu-signature` |
| Idempotency | D: duplicate references rejected ("you can't pay twice by accident") | Reference-based (verify) | Recommends idempotent processing; reference rules ? | **Not documented**: must be enforced by Kintovo plus status queries |
| Licensing status (relevant regulator) | Paga is a CBN-licensed operator (confirm the licence type in writing) | CBN-licensed (confirm) | CBN-licensed (confirm) | **SEC approval-in-principle (ARIP, August 2024)**, per press reports; status under the CBN Non-Security VA Regulations (5 November 2026) **unknown** |

## 2. Per-asset availability (from the official evidence above)

| Asset | Collection | Payout | Settlement | Conversion | Countries | Limits | Fees and timing |
|---|---|---|---|---|---|---|---|
| NGN | Paga D, Paystack D, Flutterwave D, Busha D | Paga D, Paystack D, Flutterwave D, Busha D | NGN bank or provider balance | n/a | Nigeria | Paga sub-account limits per account (example); others ? | See matrix |
| USD | Paga D (settles NGN), Paystack D (cards; USD to Zenith dom account), Flutterwave D (settles NGN by default) | No candidate documents USD bank payouts to talent for Kintovo's model: **gap** | NGN (Paga, Flutterwave default); USD dom account (Paystack) | Paga: rate on arrival; others ? | Payer abroad; payee Nigeria | Per-rail minimums (Paga) | Paga fees returned per request; Paystack international 3.9%; Flutterwave 4.8% |
| EUR | Flutterwave C ("30+ currencies") | ? | ? | ? | ? | ? | ? |
| GBP | Flutterwave C | ? | ? | ? | ? | ? | ? |
| USDT (per network) | Busha D (5 networks) | Busha D | Busha balance | Busha D (quote valid 3 minutes) | Busha lists NGN, KES, GHS, USD fiat | ? | Per quote |

**EUR and GBP have no confirmed route** with these four. Options:
- ask Flutterwave for written specifics;
- evaluate a cross-border payout specialist later;
- or launch without EUR and GBP payouts, keeping them as contract currencies collected and settled in NGN, with the FX disclosed.

Founder decision.

## 3. Assessment per provider

**Paga Engine** (incumbent; Sandbox integration exists).
- Strengths:
  - strong NGN payouts with reference idempotency;
  - documented USD inbound by ACH, wire and SWIFT, settling in NGN;
  - Kintovo's code already speaks its hash schemes.
- Weaknesses:
  - no published pricing;
  - its sub-account model makes Kintovo the legal owner of third-party balances (02 §3);
  - no EUR or GBP;
  - no USDT;
  - the USD webhook is unsigned.
- Fit: payouts and USD inbound, **if** Paga confirms the marketplace model in writing and counsel clears the fund flow.

**Paystack.**
- Strengths:
  - documented split payments that settle directly to sub-account bank accounts, which fits Model A without Kintovo holding talent funds;
  - clear published NGN and transfer fees;
  - USD settlement for Nigerian businesses (Zenith domiciliary).
- Weaknesses:
  - escrow and crypto are ineligible;
  - marketplace eligibility needs registration documents and confirmation;
  - developer docs couldn't be re-read this session.
- Fit: **leading candidate for NGN (and card USD) collection with split settlement** under Model A.

**Flutterwave.**
- Strengths:
  - split payments;
  - widest currency claims ("30+ currencies"; payouts to "40+ countries");
  - published NGN pricing.
- Weaknesses:
  - marketplaces need pre-approval;
  - 10% rolling reserve possible;
  - the webhook is a shared secret, not a signature;
  - stored value prohibited;
  - transfers docs unavailable.
- Fit: **alternative or second rail**, especially if EUR and GBP become a requirement; needs written currency specifics.

**Busha Business.**
- Strengths:
  - the only candidate with documented USDT on named networks;
  - signed webhooks;
  - USDT-to-NGN payout quotes;
  - SEC approval-in-principle (2024).
- Weaknesses:
  - no idempotency documented;
  - no fee schedule;
  - "customer" profiles imply balances held per customer, which raises the custody question;
  - its status under the **CBN Non-Security VA Regulations (effective 5 November 2026)** is unknown.
- Fit: **USDT only, deferred** until Busha confirms its CBN licence or authorisation, the networks it's approved for, and Kintovo's use (06).

## 4. Recommendation (provisional, pending written answers and counsel)

1. **NGN collections:** (Model A selected by the founder, DR-001; fee charged on top, so the professional's sub-account must receive exactly the milestone amount: see DR-001 §5 for the questions this raises) Paystack primary under Model A (split to verified talent sub-accounts; Kintovo's commission as the main-account share). Flutterwave is the fallback.
2. **NGN payouts outside splits** (for example partial settlements, refunds): Paga or Paystack transfers, chosen on written approval and fees.
3. **USD from foreign businesses:**
   - Paga cross-border (USD in, NGN out) when Paga confirms the marketplace use;
   - or Paystack international cards with USD settlement to a Zenith domiciliary account.
   - Disclose FX either way.
4. **EUR and GBP:** contract currencies only at launch (converted at collection); no EUR or GBP payouts until a provider confirms in writing.
5. **USDT:** do not launch. Keep the design (03) and the evaluation-only adapter. Revisit when:
   - counsel advises on the CBN regime;
   - Busha (or another provider) shows a CBN licence or authorisation covering Kintovo's use;
   - the network is chosen from those the licensed provider supports (Busha lists BEP20, ERC20, TRC20, Plasma and Solana; choose on fees, provider support and the CBN approved-instrument status, not popularity).

Recommendation becomes final only after the provider questionnaires (08) are answered **in writing**.

## Sources (official pages read)

- Paga Engine:
  - [Get started](https://developer-docs.paga.com/docs/get-started)
  - [Subsidiary accounts](https://developer-docs.paga.com/docs/subsidiary-accounts)
  - [USD collection (ACH, Wire, SWIFT)](https://developer-docs.paga.com/docs/paga-dynamic-payment-identifier-usd-collection)
  - [Money transfer payout](https://developer-docs.paga.com/docs/money-transfer-payout)
  - [Authentication](https://developer-docs.paga.com/docs/authentication)
  - [USD webhook reference](https://developer-docs.paga.com/reference/usd-bank-transfer-usdpaymentwebhook)
- Paystack:
  - [Ineligible businesses](https://support.paystack.com/en/articles/2127042)
  - [Supported businesses](https://support.paystack.com/hc/en-us/articles/360009972619-What-types-of-businesses-are-eligible-to-use-Paystack)
  - [Split payments](https://paystack.com/docs/payments/split-payments/) (search summary only; page returned 403)
  - [Transfers pricing](https://support.paystack.com/en/articles/2130370)
  - [International charges](https://support2.paystack.com/hc/en-us/articles/360009882020-How-much-does-Paystack-charge-for-international-transactions)
  - [USD acceptance](https://support2.paystack.com/hc/en-us/articles/360009973799-Can-I-accept-payments-in-US-Dollars-USD)
  - [Stamp duty](https://support.paystack.com/en/articles/7573314)
- Flutterwave:
  - [Split payments](https://developer.flutterwave.com/docs/split-payments)
  - [Webhooks](https://developer.flutterwave.com/docs/webhooks)
  - [Nigeria pricing](https://flutterwave.com/ng/pricing)
  - [Terms](https://flutterwave.com/ng/terms)
  - [Merchant service agreement](https://flutterwave.com/ng/merchant-service-agreement)
  - [Send money](https://flutterwave.com/ng/send-money)
- Busha:
  - [Supported currencies](https://docs.busha.io/guides/reference/supported-currencies)
  - [Crypto payouts](https://docs.busha.io/guides/payouts/process-crypto-payouts)
  - [Customer payouts](https://docs.busha.io/examples/customer-payouts)
  - [Webhooks](https://docs.busha.io/guides/webhooks/setup.md)
  - [Transactions on behalf](https://docs.busha.io/guides/customers/transactions-on-behalf.md)
  - Licence press: [Finextra](https://www.finextra.com/newsarticle/44653/busha-and-quidax-granted-provisional-licenses-by-nigerian-sec), [SEC press release](https://sec.gov.ng/press-release-update-on-the-secs-accelerated-regulatory-incubation-program-and-regulatory-incubation-program)
