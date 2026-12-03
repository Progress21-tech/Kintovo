# Escrow provider questionnaires (prepared 3 December 2026)

**Status:** ready to send. **Not sent.**
- Kintovo has not contacted any provider. The founder decides whether and when to send these, and sends them personally.
- Sending a questionnaire is **not** an application, does not accept any terms, and commits Kintovo to nothing.
- Don't attach internal documents. The description in §1 is all a provider needs.

**Why:** `22` found that no candidate qualifies on public evidence. These questions cover every material gap. A provider can be recommended for selection only after its **written** answers are in hand, and counsel has reviewed them.

**Suggested order:**
1. **Payscrow** (§3): the strongest candidate.
2. **EscrowPay** (§4): can't be assessed without its documents.
3. **Payluk** (§5): fails five requirements as documented. Send only if the founder wants its position on record.

## 1. Covering letter (use for each provider)

> **Subject:** Marketplace milestone escrow: due-diligence questions from Kintovo
>
> Dear [Provider] team,
>
> Kintovo is a Nigerian platform where businesses hire independent professionals for projects that are delivered in milestones. We are assessing third-party escrow providers for a small, NGN-only pilot and would be grateful for written answers to the questions below.
>
> The arrangement we are looking for:
> - Each milestone is funded by the business **before** work on it starts, as its own escrow.
> - The funds are held by the escrow provider, or a regulated bank, **never by Kintovo**.
> - The funds are released to the professional's verified **bank account** when the business approves the milestone, or refunded to the business's original payment method or bank account.
> - Disputes are decided by the provider or an independent adjudicator, **not by Kintovo**.
> - Kintovo's platform fee is paid by the business on top of the milestone, and is earned only on release.
> - Kintovo does not offer wallets or stored balances to its users.
>
> We are not applying for an account or accepting terms at this stage. Answers in writing (email is fine), with links to the governing terms and any agreements, would be ideal. Where something isn't supported, a clear "no" is just as helpful.
>
> Kind regards,
> [Name], [Title], Kintovo
> [Contact email]

## 2. Questions for every provider

**A. Authority and custody**
1. Your company's full legal name, RC number and registered address. Every CBN licence, approval or registration you hold, with numbers. If you hold none, the legal basis on which you hold or direct third-party funds.
2. The bank or institution that holds escrowed funds, by name. The account type (trust, escrow, segregated client account or pooled operating account). Whether the funds are protected from your creditors, and from Kintovo's, if either becomes insolvent. A copy of the trust, escrow or custody agreement, if one exists.
3. Who are the parties to the escrow agreement (the business, the professional, your company, Kintovo)? What is Kintovo's legal role in it?
4. Do your current terms of service govern API (marketplace) transactions? If they're being updated, when, and is a draft available?

**B. The milestone flow**

5. Can each milestone be a separate escrow, funded only when the professional is about to start it, with the same business and professional across several escrows?
6. Release: can it follow the business's approval in Kintovo's product, without Kintovo ever holding a code or credential that belongs to the business? Exactly how is the business's authorisation captured?
7. Review window and inactivity: what happens if the business doesn't respond after delivery, and if the professional never delivers? Are these periods configurable per escrow? **Kintovo has not chosen any automatic release period, and won't without legal advice.**
8. Disputes: who decides, on what evidence, and within what timeline? Is there an appeal? **Can Kintovo be excluded from deciding outcomes?**
9. Partial outcomes: can a disputed or settled milestone be split, with part released to the professional and the rest refunded to the business, by your decision or by both parties' agreement?

**C. Where money goes**

10. Refunds: can they go back to the business's **original payment method or bank account**, rather than a balance on your platform? Can Kintovo send a refund instruction after a cancellation both parties agreed?
11. Releases: can they go **directly to the professional's verified Nigerian bank account**, without passing through a balance or wallet on your platform?
12. Is a wallet or stored balance ever created for the business, the professional or Kintovo? If so, when, and can it be avoided entirely?
13. Kintovo's fee: can Kintovo's platform fee be collected in the same payment as the milestone, and settled to Kintovo's own bank account separately, only when the milestone is released? Is it inside or outside any fee cap?

**D. Verification**

14. Which KYC and KYB checks do you perform on businesses and professionals (for example BVN, NIN, CAC records, bank account name match)? Which can Kintovo rely on, and which must Kintovo do itself?
15. Which documents and approvals do you need from Kintovo (KYB, licences, AML/CFT policies)?

**E. Charges and limits**

16. Your full fee schedule: escrow, funding (by bank transfer and by card), release, refund, payout or withdrawal, dispute, chargeback, setup and monthly fees, and VAT. Who can be configured to pay each one? **Can the business pay all of them, so the professional receives exactly the milestone amount?**
17. Are fees refundable when an escrow is cancelled or refunded? Can your fees change during an escrow that's already funded?
18. Minimum and maximum escrow amounts; daily and monthly limits; settlement timings for releases and refunds; any reserves or holds.
19. Is negotiated pricing available for marketplace volume?

**F. Technical**

20. Sandbox: its base URL, how access is granted, and how closely it matches live behaviour.
21. Idempotency: does any create, release or refund call accept an idempotency key? If not, what is the guaranteed behaviour of a retried request with the same reference?
22. Webhooks: the signing scheme; whether there is a dedicated signing secret, separate from the API key; whether a timestamp is signed; the replay window; the retry schedule; the event list. Is there a status-query endpoint for every escrow, release, refund and payout?
23. Payouts: how does Kintovo learn that money actually **reached** the professional's bank, as distinct from being released, including bank returns and reversals?
24. Reconciliation: are settlement and transaction reports available by API or export? Rate limits? IP allow-listing?
25. Support: the channels, response times and any service level agreement for marketplace merchants. Your incident and downtime notification process.

**G. Liability**

26. Liability for chargebacks on card-funded escrows, for fraud, and for errors on your side. Any liability cap.

## 3. Payscrow (Ewossy Services Ltd): additional questions

Address: info@payscrow.net (privacy questions: hello@payscrow.net). Public pages read on 3 December 2026: the website, Terms ("Revised November 2022"), Policies, Privacy (July 2026), and the Broker API v3 documentation (20 November 2026).

1. Your terms say escrow funds are in "an account maintained by PayScrow" separate from your operating account. Your Policies say funds are "secured in trust with CBN-licensed Deposit Money Banks". Which bank holds the funds, in whose name is the account, and is it a trust account?
2. Your website says "We are not a wallet". Your API says that, without bank allocations, proceeds go to "their PayScrow wallet", and that inactivity refunds go to "the customer's PayScrow wallet". If Kintovo always supplies bank allocations, can every release **and every refund** avoid a wallet?
3. The API documents no refund endpoint. How is a refund requested after a cancellation both parties agreed, or after a dispute decision? Where does the money go?
4. Release uses the buyer's escrow code, submitted by the marketplace's server. Can the business approve release on a Payscrow-hosted page, or by some other means, so Kintovo never handles the code? If not, what are the security requirements for a marketplace that does?
5. Your FAQ describes a milestone product funded "upfront". Can Kintovo instead start **one transaction per milestone** for the same business and professional?
6. Can one transaction's `settlementAccounts` allocate the milestone amount to the professional's bank account and Kintovo's fee to Kintovo's bank account, both paid only on release, and on a partial outcome pro rata?
7. Who is the "neutral arbiter" in Level 1 disputes: a Payscrow employee or an independent party? What are the timelines? What happens at Level 2?
8. Your fee is "2% + ₦100", but the API's quote example shows ₦1,600 on ₦100,000. Which is correct? Is there a cap? Is the minimum transaction ₦0 or ₦1,000? Are there payout fees, and is VAT added?
9. For API orders, which applies: the terms' 5-day inspection and 10-day delivery deadlines, or the API's configurable review period (1–30 days)?
10. Please share the sandbox (staging) API base URL.

## 4. EscrowPay (EscrowLink Technologies Limited): additional questions

We couldn't load any official EscrowPay page: escrowpay.app and api.escrowpay.app didn't load, and docs.escrowpay.app showed an empty API explorer. Everything Kintovo knows comes from partner articles in Nairametrics (3 August and 21 October 2026) and Techpoint (25 June 2026).

1. Please send links to your terms of service, privacy policy, merchant API documentation and pricing for API (marketplace) transactions.
2. Please confirm the legal entity, EscrowLink Technologies Limited, RC 9473181, and any licence it holds.
3. The articles say funds sit "in an account at Rubies MFB… Rubies releases it on EscrowPay's instruction". Is that account a trust or segregated account? Who is its legal owner? What happens to the funds if EscrowPay becomes insolvent?
4. EscrowPay Services lets clients fund "each milestone as it comes". Is the same available **through the API** for a marketplace, with the marketplace's own fee?
5. The Services fee is 10%, of which the provider pays 5% "taken from the payout". Through the API, can the **business** pay all charges, so the professional receives exactly the milestone amount? What is the API's pricing?
6. Disputes are reviewed by "EscrowPay's team". What are the timelines and the evidence rules? Can a marketplace require that it never decides outcomes?
7. Stages are "paid automatically" if the client doesn't respond within 72 hours. Is that period configurable per marketplace, including switched off? (Kintovo has not approved any automatic release period.)
8. Are there wallets or stored balances anywhere in the flow? Where do refunds go?

## 5. Payluk: additional questions (send only if the founder wants Payluk's position on record)

Address: partners@payluk.ng (merchant access); support@payluk.ng. Public pages read on 3 December 2026: docs.payluk.ng, including the changelog to 2 December 2026, and payluk.ng (help pages updated 2 October and 18 November 2026, terms and privacy dated December 2024).

1. Your docs say "Payluk does not resolve disputes between your customers" for merchant escrows, while your terms say "Payluk team reviews all evidence". Can a merchant's escrows be decided by Payluk's dispute team (or an independent adjudicator) rather than by the merchant?
2. Can releases go **directly** to a seller's bank account, and refunds directly back to the buyer's bank account, with no Payluk wallet balance?
3. Can a merchant be configured so that it **cannot** initiate withdrawals from its customers' wallets?
4. Your fee is capped at ₦10,000 per escrow "commission included". Can Kintovo's commission sit outside that cap and settle to Kintovo's bank account on release?
5. What is Payluk's legal name and RC number? Is there a trust or segregated account at Safe Haven MFB, or do funds sit in a pooled Payluk account?
6. Customers created through the API "don't go through Payluk's full KYC flow". What verification does Payluk perform on them, and what does it expect of the merchant?
7. Do you plan to add idempotency keys, a dedicated webhook signing secret and a signed timestamp? Which rate limit applies: 60 or 10 requests per minute?

## 6. Recording answers

For each reply:
1. Save the original email and every attachment under `docs/finance/provider-answers/<provider>/` (create the folder when the first answer arrives), named with the date received.
2. Add an entry to `22` §6: who answered (name and role), the date, and the questions answered or still open.
3. Mark the evidence **W** (a written provider answer). It ranks above D, T and M, but it is still not regulatory proof: counsel reviews it.
4. Don't paste API keys, bank details, contract prices marked confidential, or personal data into the repository.
