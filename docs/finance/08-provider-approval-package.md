# H. Provider approval package

**Status: drafts only. Nothing has been sent.** The founder must review, complete the bracketed details, and authorise each message before it is sent from Kintovo's own business email. No provider has approved Kintovo for anything.

## 1. Approval status tracker

| Provider | Account status | Written approval of Kintovo's model | Evidence |
|---|---|---|---|
| Paga Engine | Sandbox integration in code; Sandbox account approval **not evidenced in the repository**; Live not applied | None | — |
| Paystack | No account evidenced | None | — |
| Flutterwave | No account evidenced | None | — |
| Busha Business | No account evidenced; evaluation-only adapter | None | — |

Update this table only with a dated written reply (email or signed document), stored outside the public repository with a reference here. **A reply that only shares API keys or says "you can sign up" is not an approval.**

## 2. Business description (shared by all drafts)

> Kintovo ([legal name], RC [number], Nigeria) is an online platform that connects businesses with African professionals and creators. Kintovo structures work into projects, records agreements and milestones between the business and the professional or creator, and coordinates delivery and approval.
>
> Businesses pay for agreed work: project milestones, individual professional engagements, and creator campaign fees and performance bonuses. Professionals and creators receive the agreed compensation for approved work. Kintovo charges the business a separate platform fee, a percentage of each milestone, on top of the professional's agreed compensation [rate to be confirmed]. The professional's agreed amount is never reduced by Kintovo's fee.
>
> Businesses may be in Nigeria or abroad. Professionals and creators are initially in Nigeria. We want to support NGN, and where available USD, EUR and GBP, and later USDT, subject to your products, your approval and applicable regulation.
>
> Kintovo does not want to hold customer funds, operate wallets or provide escrow unless that is explicitly permitted and structured with a licensed partner. Our preferred flow is: when a business approves a milestone, the business pays the milestone amount plus our platform fee in one payment. Your platform settles exactly the professional's agreed amount directly to the professional's verified bank account, and the platform fee to us.

## 3. Common questions (ask every provider to answer in writing)

1. Is Kintovo's business model, as described, permitted on your platform? Which product and agreement apply, and does it need additional approval (for example, marketplace pre-approval)?
2. Are marketplace or third-party service payments supported, so the professional, not Kintovo, is the beneficiary of their share?
3. Can Kintovo collect payments on behalf of participating professionals and creators? If so, under what contractual structure, and does Kintovo need its own licence?
4. Are provider-held balances, sub-accounts or connected accounts available for this use? Who legally owns funds in them?
5. Can funds be released conditionally against milestone approval, or settlement delayed until an instruction? If not, please confirm that it is not supported.
6. Are partial payouts or partial settlements of a payment permitted?
7. Do you support USDT collection and payouts? On which networks? Under which Nigerian licence or authorisation, including the CBN Regulations for the Operations of Non-Security Virtual Assets (November 2026)?
8. Which countries and currencies are permitted, for both collection (payer country and currency) and settlement or payout (payee country and currency)? Specifically NGN, USD, EUR and GBP.
9. Are refunds (full and partial), reversals, chargebacks and disputes supported for split or marketplace transactions? Who is liable for each?
10. Which licences, registrations, KYB documents and approvals do you require from Kintovo, and what KYC do you perform on payers and payees?
11. Transaction, daily and monthly limits; settlement timelines; reserves or holds; minimum and maximum amounts.
12. Full fee schedule: collection, payout, FX or conversion, refund, chargeback, monthly or setup fees, and VAT.
13. Technical: webhook signature scheme, idempotency guarantees for duplicate references, status-query endpoint, settlement and reconciliation reports (API or export), Sandbox access, IP allow-listing.

14. Can one charge be *milestone + platform fee*, with the professional's sub-account receiving **exactly** the milestone amount (a flat split) and Kintovo the remainder?
15. On a split, who bears your processing fees and stamp duty? Can Kintovo's main account bear all of them, so the professional's share is never reduced?
16. What happens if fees exceed Kintovo's share of a split (for example, does the whole amount settle to the main account)? Please describe the exact behaviour.
17. How are refunds and chargebacks on a split debited, between the sub-account and the main account?
18. Can settlement of a split be delayed or paused per transaction (for example, if a dispute is raised after payment)? If not, please confirm.

## 4. Provider-specific questions

**Paga Engine**
- Our Sandbox design uses subsidiary accounts for businesses and talent, with withdrawals to banks. Is that permitted for a marketplace, or should we use a different product? Your docs say the merchant "remain[s] its legal owner". What does that mean for funds belonging to talent?
- USD collection (ACH, wire, SWIFT) settles in NGN. Is it available to Kintovo for payments from foreign businesses for services rendered by Nigerian professionals? What documentation is required, and what are the fees, minimums and FX spread?
- The USD payment webhook has no documented signature. Is there one? If not, is the status query the authoritative confirmation?
- Is there any EUR or GBP collection or payout product?
- Can bulk payouts be used via the API, or only through the portal?

**Paystack**
- Your support pages list "Marketplace" both as supported and as requiring registration documents, and list escrow as ineligible. Please confirm Kintovo's eligibility in writing. Confirm that split payments to professionals' subaccounts, with Kintovo's commission retained, are not treated as escrow.
- Do split settlements go directly to each subaccount's bank account, and on what schedule? Can a subaccount be a Nigerian individual (not a business)?
- USD: can international card payments be split, with the subaccount's share settled in USD or NGN? What are the requirements (Zenith USD domiciliary account) and the settlement timeline?
- EUR and GBP: is collection or settlement available for a Nigerian business?

**Flutterwave**
- Your Terms list marketplaces, payment facilitators and stored value on behalf of others as requiring pre-approval. Please start the pre-approval for Kintovo's model and list the requirements.
- Would the 10% rolling reserve (MSA) apply to Kintovo? On what basis?
- Which currencies can a Nigerian business collect in and settle to: USD, EUR or GBP domiciliary? Which payout currencies and countries are available for paying Nigerian professionals?
- Webhooks use a shared `verif-hash`. Is a body signature (HMAC) available?

**Busha Business**
- What is Busha's current status under the SEC (ARIP) and under the CBN Non-Security Virtual Asset Regulations (November 2026)? Which licence or authorisation covers stablecoin payments for merchants?
- Can Kintovo accept USDT from businesses (including foreign businesses) and either pay Nigerian professionals in NGN via your payout, or pay them in USDT to their own wallets? Who is the customer of record for each?
- Which USDT networks are approved for this use? Required confirmations per network? Policy for deposits on the wrong network or token?
- "Customer" profiles hold balances. Can the flow work without Kintovo or its customers holding balances on Busha (immediate conversion and payout)?
- Idempotency for quotes and transfers (duplicate protection), webhook retry policy, and the fee schedule.

## 5. Communication drafts (do not send without founder authorisation)

**Subject:** Kintovo: marketplace payment eligibility and product questions

> Dear [Provider] Partnerships / Compliance team,
>
> [Business description from §2.]
>
> Before we apply or integrate, we would be grateful for written answers to the questions attached (common questions 1–13 and the questions specific to [Provider]). In particular we need to know whether our model is permitted, and which of our intended flows require additional approval or licensing.
>
> We are happy to provide our CAC documents, a product walkthrough, and expected volumes:
> - [monthly transaction count and value estimate];
> - [average milestone value];
> - [share of foreign business customers].
>
> Kind regards,
> [Name], [Title], Kintovo
> [Email] · [Phone]

**What to attach:** the questions in §3 and the provider's section of §4. Keep a copy of each reply, and record the date and sender in §1.

## 6. Requirements likely needed for applications (collect in advance)

These come from Paga's and Busha's documentation and Paga's older business page. Each provider will confirm its own list.
- CAC certificate and status report, memorandum and articles;
- directors' and shareholders' IDs and BVNs;
- proof of address;
- TIN and VAT registration;
- bank statements;
- AML/CFT policy;
- privacy policy and terms of service, including payment, refund and dispute terms;
- a description of the fund flow (02 §5) and expected volumes;
- website and live product walkthrough.

Counsel's opinion on the fund flow (06 §3) will strengthen every application.
