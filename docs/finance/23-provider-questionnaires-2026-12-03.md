# Escrow provider questionnaires: final outbound packages (3 December 2026)

**Status:** final, ready to send. **Not sent.**
- **No provider has been contacted.** The founder sends each package personally, in the order in §1, and records it there.
- Sending a package is **not** an application. It accepts no terms, creates no account and starts no integration, and it does not mean any provider is approved or selected.
- **Purpose:** written answers to the requirements that public evidence couldn't settle (`22` §4–§6). Answers are assessed under §6 and recorded in `22`.

## 1. Send order and status

| Order | Provider | Package | Send to | Status | Date sent | Reply received |
|---|---|---|---|---|---|---|
| 1 | **Payscrow** (Ewossy Services Ltd) | §3 | info@payscrow.net (the support address on payscrow.net) | **Not sent** | — | — |
| 2 | **EscrowPay** (EscrowLink Technologies Limited, per news) | §4 | **Not yet known.** Use a contact channel on EscrowPay's own website or app once it loads. Don't rely on contact details found only in partner articles. | **Not sent** | — | — |
| 3 | **Payluk** (only if its formal position is needed on record) | §5 | partners@payluk.ng (the merchant-access address in Payluk's onboarding docs) | **Not sent**; conditional | — | — |

Payluk already fails five mandatory requirements in its own documentation (`22` §5). Its package exists only so that the founder can put Payluk's formal position on record if that is ever needed: for example, if Payscrow and EscrowPay both fail.

## 2. How to send

1. Send from the founder's own Kintovo email address. Paste the package text into the email body exactly as written; don't attach internal documents.
2. Fill in only the bracketed fields: the reply date, and the name, title and contact address in the signature.
3. Keep a copy of the sent email, and update the table in §1 with the date sent.
4. **Stop and bring it back for review** if a provider responds with any of these, rather than signing or clicking through:
   - a form to sign, an NDA, onboarding steps, an account invitation, API keys, or terms to accept;
   - a request for Kintovo's business documents.
5. A phone call or meeting is fine for context, but ask the provider to **confirm in writing** anything that matters. Only written answers count as evidence (§6).
6. If there is no reply by the date given, send one polite reminder. Then record "no reply". No reply counts as unanswered, never as a yes.

## 3. Package 1: Payscrow (send first)

**To:** info@payscrow.net · **From:** the founder · **Attachments:** none

**Subject:** Marketplace milestone escrow: due-diligence questions from Kintovo

> Dear Payscrow team,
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
> We would be grateful for a reply by [date: the founder sets this, for example 10 working days after sending].
>
> Kind regards,
> [Name], [Title], Kintovo
> [Contact email]

### Questions for Payscrow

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

**H. Questions specific to Payscrow**

Based on the public pages Kintovo read on 3 December 2026: payscrow.net (website, FAQ, Terms "Revised November 2022", Policies, Privacy "Last updated July 2026") and the Broker API v3 documentation ("Updated 20 November 2026").

27. Your terms say escrow funds are in "an account maintained by PayScrow" separate from your operating account. Your Policies say funds are "secured in trust with CBN-licensed Deposit Money Banks". Which bank holds the funds, in whose name is the account, and is it a trust account?
28. Your website says "We are not a wallet". Your API says that, without bank allocations, proceeds go to "their PayScrow wallet", and that inactivity refunds go to "the customer's PayScrow wallet". If Kintovo always supplies bank allocations, can every release **and every refund** avoid a wallet?
29. The API documents no refund endpoint. How is a refund requested after a cancellation both parties agreed, or after a dispute decision? Where does the money go?
30. Release uses the buyer's escrow code, submitted by the marketplace's server. Can the business approve release on a Payscrow-hosted page, or by some other means, so Kintovo never handles the code? If not, what are the security requirements for a marketplace that does?
31. Your FAQ describes a milestone product funded "upfront". Can Kintovo instead start **one transaction per milestone** for the same business and professional?
32. Can one transaction's `settlementAccounts` allocate the milestone amount to the professional's bank account and Kintovo's fee to Kintovo's bank account, both paid only on release, and on a partial outcome pro rata?
33. Who is the "neutral arbiter" in Level 1 disputes: a Payscrow employee or an independent party? What are the timelines? What happens at Level 2?
34. Your fee is "2% + ₦100", but the API's quote example shows ₦1,600 on ₦100,000. Which is correct? Is there a cap? Is the minimum transaction ₦0 or ₦1,000? Are there payout fees, and is VAT added?
35. For API orders, which applies: the terms' 5-day inspection and 10-day delivery deadlines, or the API's configurable review period (1–30 days)?
36. Please share the sandbox (staging) API base URL.

## 4. Package 2: EscrowPay (send second)

**To:** a contact channel confirmed on EscrowPay's official website or app (not yet available; see §1) · **From:** the founder · **Attachments:** none

**Subject:** Marketplace milestone escrow: due-diligence questions from Kintovo

> Dear EscrowPay team,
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
> We would be grateful for a reply by [date: the founder sets this, for example 10 working days after sending].
>
> Kind regards,
> [Name], [Title], Kintovo
> [Contact email]

### Questions for EscrowPay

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

**H. Questions specific to EscrowPay**

Kintovo could not load any official EscrowPay page on 3 December 2026 (escrowpay.app and api.escrowpay.app did not load; docs.escrowpay.app showed an empty API explorer). Our understanding comes only from articles in Nairametrics (3 August and 21 October 2026) and Techpoint (25 June 2026); please correct anything below that is wrong.

27. Please send links to your terms of service, privacy policy, merchant API documentation and pricing for API (marketplace) transactions.
28. Please confirm the legal entity, EscrowLink Technologies Limited, RC 9473181, and any licence it holds.
29. The articles say funds sit "in an account at Rubies MFB… Rubies releases it on EscrowPay's instruction". Is that account a trust or segregated account? Who is its legal owner? What happens to the funds if EscrowPay becomes insolvent?
30. EscrowPay Services lets clients fund "each milestone as it comes". Is the same available **through the API** for a marketplace, with the marketplace's own fee?
31. The Services fee is 10%, of which the provider pays 5% "taken from the payout". Through the API, can the **business** pay all charges, so the professional receives exactly the milestone amount? What is the API's pricing?
32. Disputes are reviewed by "EscrowPay's team". What are the timelines and the evidence rules? Can a marketplace require that it never decides outcomes?
33. Stages are "paid automatically" if the client doesn't respond within 72 hours. Is that period configurable per marketplace, including switched off? (Kintovo has not approved any automatic release period.)
34. Are there wallets or stored balances anywhere in the flow? Where do refunds go?

## 5. Package 3: Payluk (send only if its formal position is needed)

**To:** partners@payluk.ng · **From:** the founder · **Attachments:** none

**Subject:** Marketplace milestone escrow: due-diligence questions from Kintovo

> Dear Payluk team,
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
> We would be grateful for a reply by [date: the founder sets this, for example 10 working days after sending].
>
> Kind regards,
> [Name], [Title], Kintovo
> [Contact email]

### Questions for Payluk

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

**H. Questions specific to Payluk**

Based on the public pages Kintovo read on 3 December 2026: docs.payluk.ng (including the changelog to 2 December 2026) and payluk.ng (help pages updated 2 October and 18 November 2026; terms and privacy policy dated December 2024).

27. Your docs say "Payluk does not resolve disputes between your customers" for merchant escrows, while your terms say "Payluk team reviews all evidence". Can a merchant's escrows be decided by Payluk's dispute team (or an independent adjudicator) rather than by the merchant?
28. Can releases go **directly** to a seller's bank account, and refunds directly back to the buyer's bank account, with no Payluk wallet balance?
29. Can a merchant be configured so that it **cannot** initiate withdrawals from its customers' wallets?
30. Your fee is capped at ₦10,000 per escrow "commission included". Can Kintovo's commission sit outside that cap and settle to Kintovo's bank account on release?
31. What is Payluk's legal name and RC number? Is there a trust or segregated account at Safe Haven MFB, or do funds sit in a pooled Payluk account?
32. Customers created through the API "don't go through Payluk's full KYC flow". What verification does Payluk perform on them, and what does it expect of the merchant?
33. Do you plan to add idempotency keys, a dedicated webhook signing secret and a signed timestamp? Which rate limit applies: 60 or 10 requests per minute?

## 6. Assessing responses against DR-002

Each reply is assessed against the approved DR-002 decisions (`20`), not against what would be convenient.

**Rules:**
1. **A response that doesn't satisfy a mandatory requirement remains a qualification failure.** No workaround in Kintovo's own product turns a "no" into a pass where the requirement concerns the provider's arrangement (custody, disputes, wallets, money destinations).
2. **Only a written answer from the provider counts** (evidence level **W**): an email from a named person, or the provider's published terms or documentation.
3. A vague, marketing-style or "we can discuss" answer is **unanswered**, not a pass.
4. "Possible under a custom agreement" counts as **unresolved** until the arrangement is in a draft agreement that counsel can review.
5. A written answer that contradicts the provider's own published terms or documentation stays **unresolved** until the provider says which governs, and updates the published document or confirms the position contractually.
6. A provider passes qualification only when **every mandatory requirement** below is **met**, and counsel has reviewed the custody, authority and escrow-agreement answers. Even then, selection is a separate founder decision (the selection brief).

| Mandatory requirement | DR-002 | Met only if the provider confirms in writing that… | Questions |
|---|---|---|---|
| Independent dispute resolution | 12 | the provider or an independent adjudicator decides disputed outcomes; **Kintovo can't be the decider**; timelines and evidence rules are stated | 8, 9 and the provider-specific dispute questions |
| Kintovo never holds or controls customer funds | 1, 2 | a named regulated institution holds the funds, in an account that is not Kintovo's; Kintovo can only send instructions the escrow agreement allows; Kintovo never handles the business's release credentials | 1–3, 6 and the provider-specific custody and release questions |
| Provider's authority and safeguarding | 2 | the legal entity is named, with its authorisation or the legal basis for holding third-party funds, and the trust or segregation arrangement and insolvency protection are stated (counsel to review) | 1, 2, 4 |
| No spendable user wallets | 6 | no wallet or stored balance is created for businesses, professionals or Kintovo at any point in the flow | 12 and the provider-specific wallet questions |
| Direct professional bank payouts | 13 | releases go directly to the professional's verified Nigerian bank account, with payout confirmation available | 11, 23 |
| Refunds to the original method or bank | 13 | refunds go back to the business's original payment method or bank account, and a refund can be instructed after a decision or a mutual cancellation | 10 and the provider-specific refund questions |
| Per-milestone funding | 1 | each milestone can be a separate escrow, funded when work on it is about to start | 5 and the provider-specific milestone questions |
| Business bears the charges; Kintovo's fee earned on release | 3, 15 | the business can pay all charges, the professional receives exactly the milestone amount, and Kintovo's fee is settled to Kintovo only on release (pro rata on a split, returned on a refund) | 13, 16, 17 and the provider-specific fee questions |
| Reliable API | — | a sandbox; a status query; signed webhooks with a dedicated secret and replay protection; defined behaviour for retried requests (idempotency keys, or a guaranteed duplicate-reference behaviour) | 20–24 |
| Transparent, viable pricing | 3 | a complete fee schedule with no internal contradictions, and no unilateral change to a funded escrow's fees | 16–19 |

**Not pass or fail, but recorded for counsel and the founder:**
- automatic-release or inactivity rules: DR-002 decision 14 means **no duration is activated** without counsel's and the provider's confirmation;
- KYC split (question 14);
- liability (question 26);
- limits (question 18);
- support (question 25).

**After assessment:**
- The outcome goes into `22`: the evidence table for the provider, and the §4 comparison updated with W evidence.
- If a provider then meets every mandatory requirement, a **provider selection brief** is prepared for separate founder approval. Sandbox integration starts only after that approval.

## 7. Recording answers

For each reply:
1. **Keep the original email and attachments in Kintovo's business records, outside this repository.** They contain provider staff names and contact details, and possibly confidential terms.
2. In the repository, add a summary to `docs/finance/provider-answers/<provider>-<YYYY-MM-DD>.md` (create the folder with the first answer). Include:
   - the date received, and the sender's role (not their personal contact details);
   - each question number with the provider's answer quoted or summarised;
   - the §6 assessment for each mandatory requirement: **met**, **not met**, **unanswered** or **unresolved**.
3. Update `22`: the response tracker in §6, the provider's evidence table in §3, and the comparison in §4, marking the new evidence **W**. W ranks above D, T and M, but it is still not regulatory proof: counsel reviews it.
4. Don't put API keys, bank account numbers, contract prices marked confidential, or personal data in the repository.
