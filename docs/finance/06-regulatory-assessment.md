# F. Regulatory and compliance assessment

**This is not legal advice.** It sorts what was found into four groups:
- established by an official source;
- a provider's contractual requirement;
- needs legal interpretation;
- questions for qualified Nigerian financial-services counsel.

Several primary texts were only available through law-firm summaries; those findings are labelled as such and must be checked against the official text.

## 1. Regulators and what may trigger them

| Regulator | Relevance to Kintovo |
|---|---|
| **Central Bank of Nigeria (CBN)** | Payment services (PSSP and other licence categories); collecting or holding funds for others; FX and domiciliary rules; since 5 November 2026, **non-security virtual assets including stablecoins** |
| **Securities and Exchange Commission (SEC)** | Virtual assets that are securities, under the Investments and Securities Act 2025; VASP registration (ARIP) |
| **Nigerian Financial Intelligence Unit (NFIU) and SCUML (EFCC)** | AML/CFT reporting under the Money Laundering (Prevention and Prohibition) Act 2022 |
| **Nigeria Data Protection Commission (NDPC)** | NDPA 2023 and GAID 2025: processing of identity, bank and payment data; cross-border transfer |
| **Nigeria Revenue Service (NRS)** | VAT and income tax under the Nigeria Tax Act 2025 and the Tax Administration Act |
| **FCCPC** | Consumer protection (named by Olaniwun Ajayi as relevant to VA activity) |

## 2. Findings by source type

### Established by official sources

- **CBN payment service licensing.**
  - CBN guidelines define a PSSP as an organisation "licensed by the CBN to provide technical or technology infrastructure … for facilitating end-to-end electronic payment".
  - PSSPs must hold a CBN licence and report transactions to the CBN (CBN 2021 consolidated licence categorisation; [CBN PDF](https://www.cbn.gov.ng/Out/2021/CCD/Approved%20New%20Licence%20Categorization%20Requirements%20Consolidated%20-%202021.pdf)).
  - Capital figures differ between the 2021 document (₦250m) and a 2026 CBN occasional paper (₦100m; marked preliminary). Confirm which applies.
- **CBN Regulations for the Operations of Non-Security Virtual Assets in Nigeria (2026)** ([CBN PDF](https://www.cbn.gov.ng/Out/2026/CCD/REGULATIONS%20FOR%20THE%20OPERATIONS%20OF%20NON-SECURITY%20VIRTUAL%20ASSETS%20IN%20NIGERIA.pdf)). The document exists on the CBN site. **Its text could not be extracted (scanned PDF).** Everything about its content below comes from law-firm summaries.
- **NDPC GAID 2025** ([NDPC PDF](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf)), issued under NDPA §61. Cross-border transfers are covered by Article 45 and Schedule 5.

### From law-firm and adviser summaries (verify against primary text)

- **CBN VA Regulations**, per Olaniwun Ajayi (27 November 2026), ÆLEX (6 November 2026) and Babalakin via Legal 500 (27 November 2026):
  - dated 5 November 2026;
  - cover Class 1 (naira-referenced) and Class 2 (foreign-currency-referenced) stablecoins, payments, remittance, settlement, custody and on/off-ramps;
  - **foreign-currency stablecoins "may be made available in Nigeria only through a Nigerian-incorporated entity holding a Class 2 Issuer Licence and the relevant Token Approval"**;
  - a stablecoin must be approved as an **"Approved Virtual Asset Payment Instrument"** to be used for payments, and an SEC exchange listing does not by itself permit payment use;
  - providers that control wallets, conversion and settlement for merchants need CBN authorisation (an "Other Services Licence or Authorisation", reported at ₦1bn capital);
  - existing operators must register within 30 days of commencement (about 5 December 2026 if commencement was 5 November), report within 60 days and apply within 180 days;
  - unlicensed activity is penalised from ₦100m plus ₦1m a day;
  - **USDT and USDC are not named**; whether a business that pays its own suppliers in stablecoins is itself regulated is **not addressed** by these summaries.
- **Investments and Securities Act 2025:** treats virtual and digital assets as securities (§357, per Udo Udoma & Belo-Osagie, Mondaq); the SEC registers VASPs. Busha received SEC approval-in-principle under ARIP in August 2024 (SEC press release; Finextra).
- **Money Laundering (Prevention and Prohibition) Act 2022:**
  - customer identification;
  - 5-year record keeping;
  - suspicious-transaction reporting;
  - covers financial institutions (including VASPs) and DNFBPs (PwC and Mondaq summaries).
- **Nigeria Tax Act 2025** (effective 1 January 2026, per EY and KPMG):
  - VAT at 7.5%;
  - non-resident digital suppliers must register;
  - the NRS may appoint platforms or intermediaries as VAT collection agents, possibly on the full transaction value, not just commission (Mondaq commentary);
  - an expanded digital taxable presence.
- **Stamp duty:** ₦50 on NGN transfers of ₦10,000 or more, deducted by providers (Paystack support article: from 18 February 2026; Flutterwave split docs).

### Provider-specific contractual requirements

- **Paystack:** escrow services, cryptocurrency operators and unlicensed financial services are ineligible; in Nigeria, IMTOs and crypto trading are unsupported; marketplaces need registration documents.
- **Flutterwave:**
  - marketplaces, payment facilitators (unless licensed), digital wallets, crypto and stored value on behalf of others need pre-approval;
  - currency exchange and quasi-cash or stored value are prohibited;
  - 10% rolling reserve possible;
  - chargebacks debited to the merchant.
- **Paga:** Live needs business KYC; sub-account owner is the merchant; IP allow-listing for payouts.
- **Busha:** business KYB before live access; payouts from "customer" balances.

### Requires legal interpretation

1. Does Model A (provider split settlement directly to talent; Kintovo receives only commission) avoid Kintovo being a payment service provider or collecting on behalf of others? Is it enough that the provider is licensed?
2. Does the existing Paga sub-account design (Kintovo-owned balances for businesses and talent, withdrawals) amount to holding customer funds, stored value or an unlicensed payment service?
3. Is prefunding a project (Model B) lawful only through a licensed escrow or trustee? Which licence?
4. Can Kintovo accept USDT from businesses or pay talent in USDT through a licensed provider without its own CBN licence or authorisation, and how did the 5 November 2026 regulations change this?
5. Is USDT an "Approved Virtual Asset Payment Instrument", or can it become one? What about cross-border (non-Nigerian) businesses and talent?
6. FX: can foreign businesses' USD be settled to Nigerian talent in NGN under current CBN FX rules? Can talent hold USD proceeds in domiciliary accounts? What documentation is needed?
7. Is Kintovo a VAT collection agent for talent services, or only for its commission? What about withholding tax on payments to talent?
8. AML: is Kintovo itself a reporting entity (DNFBP or "other business designated by the Minister"), or does it rely on providers' KYC? What KYC must Kintovo do on businesses and talent?
9. Data protection: lawful basis and transfer mechanism for sending payment and identity data to providers and to foreign businesses; whether NDPC registration applies (substantial-volume thresholds).

## 3. Questions for Nigerian financial-services counsel

1. Under current CBN rules, which of Models A, B and C (02 §5) can Kintovo operate without its own licence, and under what contractual structure with the provider?
2. If a licence is needed, which category, capital, timeline and cost?
3. Must Kintovo's terms describe it as a "limited payment collection agent" or similar, and what wording avoids implying escrow or custody?
4. Is withholding a milestone payment during a dispute permissible under Model A (where funds were never collected), and what if funds were collected?
5. What are the CBN VA Regulations' implications for (a) accepting USDT from foreign businesses; (b) paying Nigerian talent in USDT; (c) using an SEC-ARIP provider without CBN authorisation? Is there a 30-day registration duty for Kintovo itself? (We believe not, as Kintovo is not currently operating any VA service. Confirm.)
6. FX compliance for USD, EUR and GBP inflows settled in NGN, and for talent receiving foreign currency.
7. Tax: VAT on commission; whether Kintovo is a VAT or WHT agent for talent payments; e-invoicing; non-resident business customers.
8. AML/CFT: registration (SCUML or other), KYC tiers, PEP and sanctions screening, STR duties, retention period.
9. NDPA: lawful bases, DPIA for payment and KYC data, cross-border transfer to providers and to foreign business customers, registration.
10. Consumer and contract terms: refunds, chargebacks, clawback of talent payouts, dispute resolution clauses.
11. Review of each provider's agreement before signature (reserve, set-off, liability).
12. Under the founder's provisional model (DR-001: pay per approved milestone; the business pays a separate % platform fee), is Kintovo the professional's agent, a marketplace facilitator or a principal? How should the fee and the professional's compensation be invoiced, and by whom?
13. Is VAT due on Kintovo's platform fee, including when the business is outside Nigeria? Must it be shown separately?
14. Does settling the professional's share by provider split (Kintovo never receives it) still count as collecting on behalf of others?
15. What terms are needed for: non-payment after approval, disputes raised after approval, refunds after the professional was paid, and chargebacks (11, items 5–7)?

## 4. Compliance controls to design in now (independent of the answers)

- KYB for businesses and KYC for talent proportional to payment volume; provider KYC is not assumed to cover Kintovo's own duties.
- Sanctions and PEP screening hook before first payout.
- Transaction monitoring rules: velocity, unusual amounts, round-tripping between linked accounts, and payouts to newly changed bank details (the existing withdrawal review delay is a start).
- 5-year (or longer, per counsel) retention for financial and KYC records; deletion schedule for everything else (housekeeping exists).
- No USDT, EUR or GBP payout path is enabled in code until the registry says `APPROVED_FOR_KINTOVO` (03 §2).
