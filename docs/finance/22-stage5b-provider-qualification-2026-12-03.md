# Stage 5B: provider qualification and status report (3 December 2026)

**Status:** Stage 5B in progress. **Phases 1–3 done; stopped before Phase 4.**
- **No provider qualifies on the evidence available**, so no provider is recommended for selection (§5).
- Phase 4 (sandbox integration) needs a qualified provider **and** the founder's separate approval of it. Neither exists, so no provider-specific code was written.
- **No provider was contacted.** No account, application or sandbox sign-up was made, and no terms were accepted. **No written provider answers have been received.** The questionnaires in `23` are ready for the founder to send.
- **No real money moved.** No provider API was called; the only escrow adapter is still the in-process mock, which refuses to run in production.

**Merged, 3 December 2026:** the founder merged pull request [#4](https://github.com/Progress21-tech/Kintovo/pull/4) into `main` as `d465ee7` (commits `917cd90` and `59598ee`). CI passed on the pull request (run 47045433798) and on `main` (run 47045456745). After the deploy, production `/api/health` reported `database: ok` and `schema: current`, and `/api/health/jobs` reported `ok`. The mock escrow webhook route returns 404 in production. There were no migrations and no settings changes. **The merge doesn't change the qualification outcome:** no provider is selected, and the sandbox integration stays blocked.

**Retrieval:** everything below was read on **3 December 2026** from public pages, unless stated otherwise.

## Evidence levels

| Code | Meaning |
|---|---|
| **D** | The provider's API documentation or API reference, read directly |
| **T** | The provider's terms, policies or privacy notice, read directly (with their stated date) |
| **M** | The provider's website, help centre or FAQ, read directly: marketing or self-description, not independently verified |
| **N** | News. **Partner content** (paid or company-supplied) is marked as such. |
| **—** | Not stated in anything read |

**Confirmed** means "stated in the provider's own documents", not "verified to be true". Nothing here has been checked against the CAC register, the CBN or the named banks. Only written provider answers and counsel can close those questions.

## 1. Phase 1: Stage 5A verification

| Check | Result |
|---|---|
| Branch and commits | `stage5b-provider-qualification`, branched from `main` at `28f46a2` (Stage 5A merged in pull request #3 as `eb1afc3`; accepted by the founder on 3 December 2026) |
| Stage 5A code present | Yes: `src/server/finance/*` (money, fees, snapshots, funding state machine, funding service, ledger entries, mock provider, outbox handlers, webhook ingestion, reconciliation, verification) and migration `20261203120000_stage5a_financial_foundation` |
| Baseline before any change | `tsc` 0 errors; `npm test` **131/131 passed** |
| Review | The adapter, state machine, ledger, currency handling, fee calculator, KYC/KYB model, webhook pipeline and reconciliation were reviewed for sandbox safety. Findings below. |

### 1.1 Defects fixed (they would have made a real sandbox integration unsafe or unreliable)

| # | Defect | Risk with a real provider | Fix |
|---|---|---|---|
| 1 | Release, refund, split and dispute instructions carried **no idempotency key**, and the adapter had **no "in progress" provider state** | Real providers process releases asynchronously. A retried outbox job could see the funding still "funded" and send a **second release or refund instruction** | Every instruction now carries Kintovo's idempotency key (`escrow.release:<fundingId>` etc.). The adapter contract requires a repeated key to be a no-op, and a key is recorded only once its instruction is applied, so a rejected attempt does not use it up. A new provider state, `PROCESSING`, is never treated as completed, and keeps the secured amount visible. |
| 2 | A webhook whose first processing **failed** was acknowledged as a duplicate when the provider redelivered it, and so was never processed. The retry sweep skipped events left `RECEIVED` by a crash, and **one error stopped the whole sweep**. | A provider's retries would be wasted. A funding could stay in the wrong state until someone noticed. | A redelivery of an unprocessed event is processed again; only a successfully processed event is acknowledged as a duplicate. The sweep also picks up events stuck in `RECEIVED` for over 5 minutes, and handles each event independently. |

**Files:** `src/server/finance/escrow-provider.ts`, `escrow-outbox.ts`, `funding.ts` (one line), `provider-events.ts`.
**Tests:** three new database tests in `src/server/finance-db.test.ts`:
- a repeated instruction key is a no-op, and a rejected attempt keeps its key;
- `PROCESSING` is never taken as released, and no revenue is recognised while processing;
- a dispute notice reaches the provider once;
- a failed-then-redelivered webhook is processed, then acknowledged as a duplicate;
- an event stuck after a crash is recovered by the sweep, while one still being handled is left alone.

No other Stage 5A behaviour changed. Results are in §8.

### 1.2 Not defects, but Phase 4 work any real provider will need

These are recorded so they are not mistaken for finished work:
1. **Provider request and response audit log:** a table recording each provider call (endpoint, our reference, idempotency key, status code, timing, redacted response) without secrets or personal data. This needs a migration and belongs with the first real adapter.
2. **Funding initiation output:** real providers return a hosted checkout link or payment instructions. `createFunding` currently returns only a reference.
3. **How Kintovo's fee reaches Kintovo:** for example, a settlement allocation to Kintovo's own bank account. This is provider-specific and must be confirmed in writing (questionnaire item 9).
4. **Payout confirmation:** "released" and "paid into the professional's bank" are different events at some providers (Payscrow says so explicitly). The bank payout status must be tracked separately.
5. **Scheduling:** the webhook retry sweep and the reconciliation run are not yet scheduled. The jobs infrastructure exists; enabling them is part of Phase 4.

## 2. Regulatory position (unchanged)

- A fresh search on 3 December 2026 found **no Nigerian licence specific to fiat escrow services**.
- Escrow appears in CBN licensing only as a capital deposit that licensees lodge with the CBN, which is unrelated to holding customers' money.
- The 2026 CBN virtual-asset regulations cover crypto escrow only.
- **None of the three candidates states a licence of its own.** All three point to a partner bank instead.
- Counsel must advise on whether each provider may hold or direct third-party funds, and what that means for Kintovo (`06` §3; `18` §4).

## 3. Phase 2: provider findings

### 3.1 Payluk

Pages read: docs.payluk.ng (index, the OpenAPI file in part, the changelog, escrow, milestone, dispute, fees, webhooks, authentication, onboarding and payments pages) and payluk.ng (home, help pages updated 2 October and 18 November 2026, fees, terms, privacy, security, developers).

| # | Point | Finding | Evidence |
|---|---|---|---|
| 1 | Entity, licence, legal basis | "a registered Nigerian company". **Legal name and RC number: —.** **Own licence: —.** Address: 56 F5 Street, Citec Estate, Jabi, FCT. Legal basis for escrow: —. | M |
| 2 | Funds holder, segregation, insolvency | "Escrow funds are held with a CBN-licensed partner bank, Safe Haven Microfinance Bank" (help page, updated 2 Oct 2026). Segregation is described only **in Payluk's own ledger** ("ring-fenced from spendable balances in our ledger"). Trust account, segregation at the bank, insolvency protection: **—**. The docs add that the settlement rail "changes without notice and is not part of this contract". | M, D |
| 3 | Separate milestone funding | The milestone-escrow product "holds the full amount upfront". **Per-milestone funding is possible only as one standard escrow per milestone.** | D |
| 4 | Dispute and release authority | **Docs: "Payluk does not resolve disputes between your customers… You, the merchant, handle and settle every dispute"**, and this can't be configured ("Merchant escrows are resolved by the merchant"; help, Oct 2026). The terms (December 2024) and homepage say instead that Payluk's team decides. | D, M, T (conflict) |
| 5 | Refund destination | "Refunds go to the buyer's wallet, and the escrow fee isn't refunded". Failed payments: "stays in the customer's Payluk wallet. It does not go back to their card or bank account." | M, D |
| 6 | Direct bank payouts | **No.** Releases credit the seller's Payluk wallet; "a withdrawal to their bank is a separate step". The merchant's super-admin key can initiate withdrawals from its customers' wallets through the API. | M, D |
| 7 | Wallets unavoidable | **Yes**, for release, refund and dispute outcomes | D |
| 8 | Charges | Merchant escrow 2%, **capped at ₦10,000 per escrow including the merchant's commission**, "unless agreed otherwise". Escrow fee not refunded on cancellation; the docs conflict on whether a dispute refund returns a fee share. Withdrawals: ₦10, ₦100 or ₦50 by band, plus 7.5% VAT; the docs say the fee depends on Payluk's payout partner. Minimum escrow ₦1,000. Fee changes on 30 days' notice. | M, D, T |
| 9 | NGN | NGN plus cNGN (a naira stablecoin on BNB Smart Chain); "USD isn't supported yet". Card payments and direct deposits were removed on 21 October 2026. | M, D |
| 10 | API | Sandbox `https://staging.api.payluk.ng`, live `https://api.payluk.ng`; Bearer secret key (`sk_test_` or `sk_live_`).<br>**No idempotency key.** The merchant's `reference` is described as unique, but enforcement isn't stated.<br>Webhooks: HMAC-SHA512 of the body, **keyed with the API secret key** (no separate webhook secret), **no signed timestamp or replay window**, 3 retries, best effort.<br>Status queries exist.<br>The rate limit conflicts: 60 per minute vs 10 per minute.<br>IP allow-listing in production. | D |
| 11 | KYC/KYB | Merchants: personal KYC, then a business account, then merchant approval by email. **"Customers you create through the API don't go through Payluk's full KYC flow"**: merchants are "responsible for knowing their customers"; BVN is optional. | D, M |
| 12 | Terms | Liability capped at the fees paid in the previous 12 months. Terms and privacy are dated **December 2024**, older than the 2026 product. Support by email, "typically… within one business day"; no SLA. Settlement "instant" to wallets. A merchant-level maximum escrow amount may apply (value not stated). | T, M |

### 3.2 Payscrow (Ewossy Services Ltd)

Pages read: payscrow.net (home, FAQ, about, support), Terms ("Revised November 2022"), Policies (undated), Privacy ("Last updated July 2026"), Developers, and the **Broker API v3 documentation ("Updated 20 November 2026")**.

| # | Point | Finding | Evidence |
|---|---|---|---|
| 1 | Entity, licence, legal basis | "PayScrow is a service of Ewossy Services Ltd. RC 1310657"; "an independent escrow service"; not a bank. **Own licence: —.** The terms describe it as an escrow agent acting on the parties' written agreement, an arbitrator's decision or a court judgment. Nigerian law governs. | M, T |
| 2 | Funds holder, segregation, insolvency | "a CBN-licensed Deposit Money Bank" (**not named**). "Secured in trust" (Policies) and "kept separate from the funds we use to run our business" (FAQ), **but** the terms say "an account maintained by PayScrow… separate from its operating account". **Insolvency protection: —.** No interest is paid unless requested (for a 2% charge). | M, T (conflict) |
| 3 | Separate milestone funding | The milestone product is "The client funds the whole contract into escrow upfront". The API has no milestone endpoint. **Per-milestone funding is possible only as one API transaction per milestone.** | M, D |
| 4 | Dispute and release authority | Release "requires the buyer's authorisation". Through the API, the buyer's **escrow code** is submitted by the marketplace's server (`applycode`).<br>Disputes: a Level 1 **"neutral arbiter"** verdict, then Level 2 escalation through support; the API has an `AwaitingArbiterDecision` stage.<br>Timelines: "It depends on the complexity of the case".<br>The 2022 terms set a 5-day buyer inspection and a 10-day seller delivery deadline; the 2026 API has a configurable review period (1–30 days, default 7). **Which governs API orders: —.** | M, T, D |
| 5 | Refund destination | "returned to the buyer" or "according to the buyer's payout instructions". API inactivity expiry: "goes to the customer's PayScrow wallet. A bank withdrawal is a separate step." **No refund endpoint is documented.** | T, D |
| 6 | Direct bank payouts | **Yes, as documented:** `settlementAccounts` (bank code, account number, name, amount; up to 10 per order), "generally initiated within the next business day". "A completed transaction alone does not confirm a bank payout." | D, T |
| 7 | Wallets unavoidable | **Avoidable for releases** if bank allocations are always supplied; otherwise "The merchant receives the net proceeds in their PayScrow wallet". Inactivity refunds use the wallet. Marketing says "We are not a wallet". | D, M (conflict) |
| 8 | Charges | "2% + ₦100" per transaction, **no cap stated**; who pays is configurable per order (`merchantChargePercentage` 0–100).<br>The API's worked example (₦1,600 on ₦100,000) contradicts the formula (₦2,100).<br>Minimum transaction ₦0 vs ₦1,000 (conflict).<br>Fees are non-refundable and "may change… in PayScrow's absolute and sole discretion".<br>Payout fees and VAT: **—**. | M, D, T |
| 9 | NGN | NGN in all examples; settlement to Nigerian banks. Other currencies: —. | D |
| 10 | API | Live `https://api.payscrow.net`; **sandbox base URL not documented** (staging keys "at payscrow.dev").<br>Header `BrokerApiKey`, separate keys per environment, issued after KYB.<br>**No idempotency header**; a duplicate `transactionReference` returns 409, and "A duplicate-reference response can mean the first request succeeded".<br>**Webhooks: a dedicated signing secret (generate and rotate), HMAC-SHA256 over timestamp + body, a 300-second window, a stable delivery id, up to 8 retries over about 24 hours.**<br>Status endpoint: `GET /api/v3/marketplace/transactions/{n}/status`.<br>Also: start (create), fulfilment, applycode (release), raise-dispute and charge quote.<br>**No refund or partial-release endpoint.** | D |
| 11 | KYC/KYB | Marketplace: "Complete Business (KYB) verification" before keys are issued. Buyers and sellers "can be new to PayScrow" and are set up from the contact details supplied. **Their KYC level: —.** | D, T |
| 12 | Terms | **Terms dated November 2022**; they don't describe the 2026 API flows. Liability only for gross negligence or wilful misconduct; no indirect damages. Errors must be notified within 48 hours. Support by email, phone, WhatsApp and form; response times —. Settlement "next business day" (not contractual). | T, M |

### 3.3 EscrowPay (EscrowLink Technologies Limited, per news)

**No official EscrowPay page could be read:**
- escrowpay.app and api.escrowpay.app failed to load;
- www.escrowpay.app returned 403;
- docs.escrowpay.app loaded only an empty "Merchant API Explorer" shell.

**Every fact below comes from Nairametrics and Techpoint articles that are partner content** (bylined "NM Partners", or labelled "Partner Page").

| # | Point | Finding (all N, partner content) |
|---|---|---|
| 1 | Entity, licence | "EscrowPay is a product of EscrowLink Technologies Limited (RC 9473181)"; registered with the NDPC. **Own licence: —.** |
| 2 | Funds holder | "an account held by Rubies MFB… Rubies releases it on EscrowPay's instruction"; "never held by EscrowPay". Segregation per job and insolvency protection: —. |
| 3 | Separate milestone funding | EscrowPay Services (live 20 October 2026): clients "can fund the whole contract up front or each milestone as it comes"; stages run in order. |
| 4 | Dispute and release authority | "the rest of the job is paused while EscrowPay's team reviews the evidence". The client has **72 hours** to accept, return or dispute a stage; otherwise "the stage is paid automatically". |
| 5 | Refund destination | "the buyer can be refunded"; destination: —. |
| 6 | Direct bank payouts | "released to the provider's Nigerian bank account". |
| 7 | Wallets | —. |
| 8 | Charges | Services product: "10% of the job, split equally": the client pays 5%, and the provider pays 5% "taken from the payout"; each side is capped at ₦50,000 per project. API pricing: —. |
| 9 | NGN | "jobs in Nigeria, paid in naira" (phase one) |
| 10 | API | "In August 2026, it launched the EscrowPay API" for marketplaces; named live users: BSTradeSafe and Verity Trade Global. Authentication, sandbox, signatures, idempotency and endpoints: **— (docs unreadable)**. |
| 11 | KYC | Users "verify their identity once… by NIN or BVN" (one earlier article says NIN via Prembly) |
| 12 | Terms | — (not reachable) |

The articles also disagree on the dates: Techpoint (June 2026) listed milestone escrow as a "v2 roadmap" item, while Nairametrics (October 2026) reports it live.

### 3.4 Others

Not re-researched; the findings in `16` §3.4 stand:
- **Vesicash:** no staged funding.
- **AtaraPay:** goods-oriented; no marketplace API evidence.
- **PaySureFy:** API not live.
- **Escrow.com:** doesn't serve Nigeria.
- **Paystack and Flutterwave:** no escrow product.

## 4. Phase 3: comparison against the approved model

Mandatory requirements from the Stage 5B brief, mapped to DR-002 (`20`):

| Requirement | DR-002 | Payluk | Payscrow | EscrowPay |
|---|---|---|---|---|
| Independent dispute resolution | 12 | **Not met**: the merchant (Kintovo) decides API disputes, and this can't be changed (D) | **Likely**: a "neutral arbiter" (T, D); who the arbiter is, their independence and timelines are unconfirmed | **Claimed**: EscrowPay's team decides (N only) |
| Kintovo never holds or controls customer funds | 1, 2 | **Not met in substance**: Kintovo would decide disputes and can trigger withdrawals from customers' wallets (D) | **Unverified**: account holder conflicts (Payscrow-maintained vs in trust at an unnamed bank); release relies on the buyer's code passing through Kintovo's server | **Unverified**: Rubies MFB on EscrowPay's instruction (N) |
| No spendable user wallets | 6 | **Not met**: wallets are unavoidable (D) | **Partly**: avoidable for releases with bank allocations; refunds on expiry go to a wallet (D) | **Unknown** |
| Direct professional bank payouts | 13 | **Not met**: wallet first, withdrawal separate (D) | **Met as documented**: bank allocations, next business day (D) | **Claimed** (N) |
| Refunds to the original method or bank account | 13 | **Not met**: wallet only; escrow fee kept (M, D) | **Not shown**: no refund endpoint; expiry refunds go to a wallet (D) | **Unknown** |
| Per-milestone funding | 1 | **Met** as one escrow per milestone (D) | **Plausible** as one transaction per milestone (D); unconfirmed | **Claimed** (N) |
| Reliable API, idempotency, webhooks | — | **Weak**: no idempotency; webhook signed with the API key, no timestamp; 3 retries; rate-limit conflict | **Strongest**: dedicated rotating webhook secret, signed timestamp, delivery id, 8 retries, status endpoint, 409 on duplicate reference. Gaps: no idempotency header, no sandbox base URL, no refund or partial-release endpoint | **Unknown** (docs unreadable) |
| Transparent, viable pricing | 3, 15 | 2% capped ₦10,000 **including Kintovo's commission** (a cap that would absorb Kintovo's fee unless renegotiated); withdrawal fees | 2% + ₦100, no cap; payer configurable (fits decision 3); internal conflicts; changeable at sole discretion; payout fee and VAT unknown | 10% (5% + 5%); the 5% taken from the professional conflicts with decision 3 unless the business pays both; API pricing unknown |
| Provider's own authorisation stated | — | No | No | No |
| Official terms current | — | No (December 2024) | No (November 2022) | Not readable |

**Escrow cost on one milestone,** at public prices (before Kintovo's commission, payout fees and VAT; for orientation only):

| Milestone | Payluk (2%, cap ₦10,000) | Payscrow (2% + ₦100) | EscrowPay Services (10%, each side capped at ₦50,000 per project) |
|---|---|---|---|
| ₦20,000 | ₦400 | ₦500 | ₦2,000 |
| ₦100,000 | ₦2,000 | ₦2,100 | ₦10,000 |
| ₦500,000 | ₦10,000 (cap) | ₦10,100 | ₦50,000 |
| ₦1,000,000 | ₦10,000 (cap) | ₦20,100 | ₦100,000 (both caps reached) |

## 5. Recommendation

**No provider qualifies, and no selection is recommended.** Development must not proceed to a provider integration on this evidence.

- **Payluk: does not qualify as documented.** It fails five mandatory requirements in its own documentation:
  - disputes are decided by the merchant;
  - wallets are unavoidable;
  - payouts aren't direct to bank;
  - refunds go to a wallet;
  - Kintovo would control customers' funds in substance.

  It could be reconsidered only if Payluk confirms in writing a different arrangement for Kintovo (questionnaire `23` §3). That is unlikely, given that the docs say merchant dispute handling can't be changed.
- **Payscrow: not qualified yet, but the strongest candidate.** It has the best-documented API, direct bank settlement, a neutral arbiter and configurable fee payers. Before it can be recommended, **four things must be confirmed in writing**:
  1. Who legally holds the funds, in which bank, under what trust or segregation; and Ewossy's own authorisation.
  2. Refunds to the business's bank account rather than a wallet, and a refund instruction Kintovo can send after a decision.
  3. How release is authorised without Kintovo handling the business's secret escrow code.
  4. One transaction per milestone for the same parties, and Kintovo's commission settled to Kintovo as a separate allocation.

  Its 2022 terms must also be brought up to date for the 2026 API.
- **EscrowPay: can't be assessed.** No official document could be read. On partner content it is close to the model (per-milestone funding, provider-decided disputes, bank payouts), but its 10% fee is commercially heavy, and its 72-hour automatic release would need counsel and a founder decision (DR-002 decision 14).

**Suggested next steps (the founder's decisions; nothing has been done):**
1. Send the questionnaires in `23`: Payscrow first, EscrowPay second, and Payluk only if the founder wants its answer on record.
2. Share the answers with counsel together with `06` §3 and `18` §4.
3. If a candidate then meets every mandatory requirement, it comes back as a **provider selection brief for separate founder approval**. Phase 4 starts only after that approval.
4. If no candidate qualifies, DR-002 decision 1's **documented fallback** applies (an escrowed deposit, or pay-after-approval with mitigations; `15` §2.4). Stage 5A already supports the pay-after-approval model, and it would still need a processor chosen through the same kind of qualification.

## 6. Outstanding provider questions and response tracker

**Founder decision, 3 December 2026:** send the questionnaires in this order: Payscrow, then EscrowPay, then Payluk only if its formal position is needed on record. The final packages are in `23` §3–§5. Responses are assessed under `23` §6: **a response that doesn't satisfy a mandatory DR-002 requirement remains a qualification failure.**

| Provider | Package | Sent | Reply | Assessment (`23` §6) | Qualification |
|---|---|---|---|---|---|
| Payscrow | `23` §3 | Not sent | — | — | **Not qualified** (unresolved: custody and authority, refunds, release-code flow, per-milestone funding and fee allocation) |
| EscrowPay | `23` §4 | Not sent (contact channel not yet confirmed) | — | — | **Not qualified** (no official evidence) |
| Payluk | `23` §5 | Not sent (conditional) | — | — | **Fails** on its own documentation (five mandatory requirements) |

**No provider has been contacted, and no written answer has been received.** Update this table, `22` §3 and §4 when answers arrive (`23` §7).

See `23`. In summary: authorisation and custody for all three; plus, per provider:
- **Payluk:** disputes, wallets, refunds, the fee cap and idempotency;
- **Payscrow:** refunds, the release-code flow, per-milestone transactions, Kintovo's commission allocation, the sandbox URL, fee conflicts and current terms;
- **EscrowPay:** everything, starting with access to its official documents.

## 7. Unresolved risks

| Area | Risk |
|---|---|
| Legal | No candidate states its own authority to hold or direct third-party funds. Escrow-agent status under Nigerian law is unsettled. Kintovo's own role (agent? payment facilitator?) needs counsel. Terms are stale at all three. |
| Financial | Custody arrangements are unverified (no trust or insolvency evidence). Fee schedules conflict internally and can change unilaterally. Payout fees and VAT are unknown. A cap that includes Kintovo's commission (Payluk) would absorb Kintovo's fee. |
| Operational | Dispute timelines are unknown. Payscrow's 2022 terms set inspection and delivery deadlines that may differ from its API. Automatic release rules (Payscrow's review period, EscrowPay's 72 hours) mean money could move without a disputed outcome. DR-002 decision 14 requires counsel and provider confirmation first. |
| Technical | None of the three offers idempotency keys, so a Kintovo adapter must de-duplicate by reference and status (the Stage 5A pattern supports this). Payluk's webhook signature reuses the API key and has no replay protection. Payscrow's sandbox base URL is undocumented. |
| Product | If no provider qualifies, the professional's protection depends on the fallback (escrowed deposit, or pay-after-approval with mitigations), which is weaker than escrow. |

## 8. Verification of the Phase 1 changes

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `eslint .` | 0 errors; 10 warnings, the same pre-existing warnings as on `main` (none in files changed here) |
| `npm test` | **134 tests, 134 passed, 0 failed** (131 before, plus 3 new) |
| New tests | 3 (finance database suite: 36 finance tests in total, all passing) |
| Network calls during finance tests | 0 (`fetch` stubbed to fail) |
| Migrations | None added in Stage 5B |

## 9. Confirmation

No real money was moved. No provider API, sandbox or live, was called. No provider was contacted, no account or application was created, and no terms were accepted. No production setting was changed (`payment_model`, `platform_fee` and the other finance keys remain unset). No commission rate was set.
