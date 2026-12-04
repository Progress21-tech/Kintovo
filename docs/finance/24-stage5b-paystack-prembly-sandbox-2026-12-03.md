# Stage 5B: Paystack and Prembly sandbox integrations (3 December 2026)

**Status:** built and tested **against in-test fake servers only**, on branch `stage5b-paystack-prembly-sandbox`. Pushed for founder review; **no production activation**.

**Merged, 3 December 2026:** pull request #5 merged into `main` as `6b6c8d7`. CI passed, the production migration was applied (`schema: current`), and both webhook routes return 404 in production. **Screens followed on 4 December (`25`).**

**Founder decision, 3 December 2026:** Paystack is the first payment-provider candidate and Prembly the first KYC/KYB candidate, in **sandbox only**. Escrow qualification continues separately (`22`, `23`); the founder has sent the first enquiry to Payscrow.

**Boundaries:**
- **Not escrow.** Paystack is used only for the pay-after-approval model, DR-002 decision 1's documented fallback. Escrow fundings are refused before anything reaches Paystack.
- **Nothing is live:**
  - no live key is accepted;
  - both integrations refuse to run in a production deployment;
  - their webhook routes return 404 in production;
  - a sandbox identity result never grants a permission in production.
- **No real calls yet.** No Paystack or Prembly sandbox account or key exists in this environment. No call, sandbox or live, has been made to either provider; all tests ran against in-process fakes.
- **No changes to the model or the rate.** `payment_model` and the commission rate are unchanged. Nothing makes pay-after-approval active in production.

## Evidence levels for provider facts

| Code | Meaning |
|---|---|
| **D** | The provider's own documentation, read directly on 3 December 2026 |
| **S** | The provider's published OpenAPI specification (Paystack: `github.com/PaystackOSS/openapi`, `dist/paystack.yaml`) |
| **2** | Secondary sources only (third-party guides). **To be confirmed with the provider.** |
| **—** | Not found |

Paystack's documentation site (`paystack.com/docs`, including its raw-markdown version) **refused automated access (HTTP 403)**. Paystack facts are therefore S or 2, never D.

## 1. Integrations completed

| Provider | Purpose | Status |
|---|---|---|
| **Paystack** | Payment collection for the pay-after-approval model; settlement split to the professional's subaccount; refunds; bank-account resolution; subaccounts; webhooks; reconciliation | Sandbox client and services built; tested against a fake Paystack API |
| **Prembly** | Individual KYC (BVN or NIN, then hosted liveness), business KYB (CAC), AML/PEP screening (off by default), hosted-session webhooks, admin review | Sandbox client and services built; tested against a fake Prembly API |

## 2. APIs and features implemented

### 2.1 Paystack (`src/server/finance/paystack.ts`, `collections.ts`, `payout-accounts.ts`)

| Feature | Paystack API (evidence) | Kintovo behaviour |
|---|---|---|
| Configuration | `PAYSTACK_SANDBOX_ENABLED`, `PAYSTACK_SECRET_KEY` (server-side only) | Refused unless enabled, the key starts with `sk_test_`, and this isn't production. `sk_live_` is refused outright. Every call re-checks for production. |
| Payment initialisation | `POST /transaction/initialize` (S) with `subaccount`, a flat `transaction_charge` and `bearer: account` | The business pays milestone + fee + VAT + disclosed charges. The subaccount receives **exactly the milestone**; Kintovo keeps the flat platform share and bears Paystack's fee. A retried request with the same reference is recognised (`duplicate_reference`, S). An open attempt is reused, so a double click creates nothing new. |
| Verification and status | `GET /transaction/verify/:reference` (S) | **The only source of truth.** Webhook bodies are never trusted. The amount, currency and settlement subaccount must all match, or the payment is held (`PROVIDER_AMOUNT_MISMATCH`) and the amount parked in `SUSPENSE`. Status strings are mapped as below (2). |
| Status mapping | `success`, `failed`, `abandoned`, `reversed`; anything else pending (2; the spec has no list) | Success leads to `COLLECTED`, with the fee recognised (DR-002 decision 15, fallback model) and Paystack's fee recorded as Kintovo's cost. Failure leads to `PAYMENT_FAILED`, and a new attempt is allowed. Abandoned counts as failed after 1 hour. Reversed is held for Finance, with no automatic accounting. |
| Full and partial refunds | `POST /refund` (`transaction`, `amount`), `GET /refund/:id`, `GET /refund` (S) | Refunds are capped at what was collected, with concurrent requests serialised. A repeated **idempotency key** returns the same refund. Paystack has no refund idempotency key (S), so an **uncertain** outcome (timeout or 5xx) is resolved by searching Paystack's refund list before anything is sent again. Fee and VAT are reversed pro rata. A payment refunded in full, in one refund or several, ends `REFUNDED`. |
| Bank-account verification | `GET /bank/resolve` (S) | The returned name must match the person's name; otherwise the account goes to manual review. Only the bank code, the **last four digits** and the bank's account name are stored. The call log records the path without the query string. |
| Subaccounts | `POST /subaccount` (S) | Created only when `PAYSTACK_SUBACCOUNTS_ENABLED=true` and the name matched. Collection requires an active subaccount, so the professional's share **never passes through a Kintovo balance**. **Eligibility of individual professionals is unconfirmed (§6).** |
| Webhooks | `x-paystack-signature` = hex HMAC-SHA512 of the raw body, keyed with the secret key (**2**) | Constant-time check. Each event is stored once per body hash and confirmed by verify or refund fetch. Duplicates are acknowledged; failed processing is retried on redelivery and by the sweep. The route is off unless enabled, and off in production. |
| Reconciliation | `GET /transaction`, `GET /refund` (S) | `reconcileCollections()` compares a time window and records items of these kinds: payment missing locally, status mismatch, amount mismatch, not at the provider, refund missing locally, refund amount or status mismatch. **It is not scheduled yet.** |
| Background checks | — | Outbox jobs: `payment.sync-attempt` (a missed webhook) and `payment.refund-retry` (an uncertain or pending refund) |

### 2.2 Prembly (`src/server/finance/prembly.ts`, `kyc.ts`)

| Feature | Prembly API (evidence: D) | Kintovo behaviour |
|---|---|---|
| Configuration | Host `https://api.prembly.com`, the same for sandbox and live; `X-API-Key`; sandbox keys `test_sk_` and `test_pk_` | Refused unless enabled, the key is `test_sk_`, and this isn't production. `live_sk_` and `live_pk_` are refused. |
| BVN | `POST /api/v1/verification/api/bvn_basic/` `{number}` | The 11-digit format is checked before any call. The returned name is compared in memory (order and case don't matter) and then discarded. |
| NIN | `POST /api/v1/verification/api/nin_basic/` `{number}` | As for BVN. The registry photo in the response is discarded, never stored. |
| Liveness and face match | Hosted SDK widget; `GET /api/v1/checker-widget/sdk/sessions/{id}/` with `x-organisation-id` | Kintovo **never receives images**. The widget is launched with `user_ref` set to the verification id, and the session result is read with the secret key. The session must belong to the signed-in person. Confidence of 90 or more passes; 70–89 goes to review; below 70 fails (Prembly's suggested starting thresholds, configurable). |
| CAC (KYB) | `POST /api/v1/verification/api/cac_basic/` `{rc_number, company_type}` | Only an owner or admin of the organisation can submit. The company name must match after ignoring legal suffixes, and the status must be active; otherwise it goes to review. |
| AML, PEP and sanctions | `POST /api/v1/verification/api/aml_screening/` (path conflicts with Prembly's guide; §6) | **Off by default.** It runs only when the compliance policy setting turns it on. A PEP, sanctions or FATF hit, or "requires manual review", goes to review. |
| Response codes | `00` success, `01` not found, `02` unavailable, `03` no wallet, `04` low balance (HTTP 402 on some endpoints), `05` invalid, `07` blocked, `08` recently verified, `99` error, HTTP 429 with `wait_seconds` | `01` and `05`: try again, then review after 3 failed attempts. `07`: **RESTRICTED**. `08` and unknown codes: **review** (fail safe). `02`, `99`, 429, 5xx and low balance: stays **PENDING** (nothing decided); low balance is logged as an operations alert. |
| Webhooks | `X-Prembly-Signature` = base64 HMAC-SHA256 keyed with the **public** key; retried up to 5 times over 24 hours for SDK sessions | The signature is checked, but Prembly says it doesn't prove origin, so **every session is confirmed through the secret-key API**. De-duplicated by session id. Failed processing returns 500 so that Prembly retries. |
| Duplicate requests | — | A keyed HMAC of (verification, check type, input) identifies a repeat. A repeat of a completed check is answered from history **without a new (billed) call**. A retryable one is re-sent. |
| Admin review | — | `reviewVerification()` (platform ADMIN only, reason required) records a `MANUAL_REVIEW` check. The decision can verify, restrict, reject or reopen. `verificationsAwaitingReview()` lists the queue with statuses and check history; there is no identity data to show. |

**Policy defaults pending an approved compliance policy** (`kyc_policy` setting):
- ID check plus liveness required;
- AML off;
- no expiry;
- 3 ID attempts before review.

**These defaults are not a compliance decision.** The founder and counsel must approve the real policy.

## 3. Database changes

**Migration:** `prisma/migrations/20261203180000_stage5b_sandbox_providers/migration.sql`. It is **expand-only**: new types and tables plus defaulted or nullable columns; nothing is dropped or retyped. It passes `check-migrations`, `migrate diff` shows no drift, and `EXPECTED_LATEST_MIGRATION` is updated.

| Change | Purpose |
|---|---|
| `PaymentAttempt` | One collection attempt: reference, amount, recipient amount (= milestone), platform share, subaccount code, checkout link, status, and the provider's transaction id and fees. CHECK: recipient + platform share = amount. |
| `PaymentRefund` | Refund requests with a unique idempotency key, amount, status and provider refund id. CHECK: amount > 0. |
| `PayoutAccount` | Bank code, **last four digits** (CHECK: exactly four digits), the bank's account name, name-match result, subaccount code and status. Deleted with the user. |
| `FinancialVerificationCheck` | Check history: type, outcome, reason code, risk level or confidence, provider reference, reviewer and note. `requestKey` is an HMAC, never the input. |
| `ProviderCallLog` | Every provider call: operation, method, path **without the query string**, our reference, HTTP status, outcome and duration. **No bodies, headers, secrets or personal data.** |
| `FinancialVerification` + `environment`, `level`, `attempts` | `environment = SANDBOX` makes a result count as not started in production |
| Enums | `ProviderEnvironment`, `PaymentAttemptStatus`, `PaymentRefundStatus`, `PayoutAccountStatus`, `VerificationCheckType`, `VerificationCheckOutcome` |

**Merging this branch applies the migration to production automatically.** That is safe, because it only adds tables and columns and nothing writes to them in production. It is still a production schema change, so merging is the founder's decision.

## 4. Security and data minimisation

**Never stored by Kintovo:**
- BVN, NIN or RC numbers (sent once; an HMAC detects repeats);
- names, dates of birth, phone numbers and photos returned by Prembly (compared in memory, then discarded);
- face images (the liveness widget is hosted by Prembly);
- full bank account numbers (sent once to resolve and create the subaccount);
- card data (Paystack's hosted checkout);
- request and response bodies, and secrets.

**Stored:**
- provider references;
- check type, outcome, reason code, confidence or risk level, and dates;
- the verification level (for example `ID+LIVENESS`);
- bank code, last four digits and the bank's account name;
- an audit trail of every status change and decision.

**Sandbox fences:**
- test-key prefixes enforced;
- live keys refused;
- clients and individual calls refused in production;
- webhook routes return 404 in production;
- `SANDBOX` verifications never count in production (`effectiveStatus`).

**Webhooks:** never trusted on their own. Every event is confirmed by an authenticated API call before anything changes.

**Money safety:** all amounts are BigInt minor units. Every state change goes through the Stage 5A state machine with version locks and audit events. Ledger entries have fixed keys, so replays add nothing, and every test checks the ledger balances.

## 5. Test results

**`src/server/providers-sandbox.test.ts`:** 19 database tests against in-test fake Paystack and Prembly APIs. **Any other host fails the test, and none was called.** **`src/server/finance.test.ts`:** 3 new pure tests. Final totals are in §9.

| Required test | Covered by |
|---|---|
| Paystack: successful and failed payments | "successful payment…"; "failed and pending payments…" |
| Pending transactions | "failed and pending payments…" (`ongoing` changes nothing) |
| Duplicate and out-of-order webhooks | "successful payment…" (duplicate acknowledged; a late `charge.pending` changes nothing; ledger unchanged) |
| Invalid webhook signatures | "invalid webhook signatures…" (401, nothing stored); pure test of a tampered body |
| Refunds and partial refunds | "refunds: partial then the rest…" (pro-rata fee reversal; full refund across two refunds leads to `REFUNDED`) |
| Duplicate refund attempts | Same key returns the same refund (one Paystack call); over-refund refused; an uncertain refund is found, not re-sent |
| Reconciliation discrepancies | "reconciliation reports…" (status mismatch, payment missing locally) |
| Provider downtime | "provider downtime…" (nothing lost; the same attempt completes later) |
| Amount mismatch | Held for review, parked in `SUSPENSE` |
| Escrow refusal | Escrow funding refused for collection and refund; nothing reaches Paystack |
| Prembly: successful and failed checks | BVN plus liveness to `VERIFIED`; not-found handling |
| Invalid identity information | Local format check; `05`; repeated not-found leads to review after 3 attempts |
| Pending verification | `LIVENESS_REQUIRED`, `AML_REQUIRED`; provider-down outcomes stay `PENDING` |
| Provider unavailable | `02` and HTTP 503 |
| Rate limits and insufficient balance | HTTP 429 with `wait_seconds`; `04`/400 and `03`/402, with an operations alert |
| Duplicate requests | A repeat is answered from history with no second provider call |
| Manual-review outcomes | Name mismatch, borderline liveness, AML hit, CAC name mismatch; admin-only decision recorded in the history |
| Expired and restricted statuses | `07` leads to `RESTRICTED` (denied or held); an expired `VERIFIED` is denied new actions |
| Failed callbacks and retried notifications | Prembly callback fails (500), is retried and processed, then acknowledged as a duplicate; a forged signature gets 401 |
| No accidental production permissions | Live keys refused; clients refused in production; both webhook routes 404 in production; a `SANDBOX` verification denied in production; a collection attempt in production changes nothing |
| Data minimisation | The BVN and returned data are absent from the stored checks and the call log; no full account number is stored |

## 6. Provider requirements awaiting confirmation (questions to send)

**Nothing below has been asked.** The founder decides whether and when to send these questions.

### Paystack
1. **Subaccount eligibility:** can an individual, unregistered Nigerian professional be a subaccount for a marketplace? Which KYC does Paystack perform on subaccounts, and which documents does it need from them?
2. **Marketplace use:** is a services marketplace with split settlement permitted for Kintovo? Which business documents and approvals are needed, and is a separate review required? (Stage 4 research had recorded escrow as ineligible at Paystack; Kintovo is not using Paystack for escrow.)
3. **Webhooks:** confirm the current signature header and scheme (`x-paystack-signature`, HMAC-SHA512 of the body with the secret key, or the newer `Paystack-Signature` with a `whk_` signing secret), the retry schedule, and the IP allow-list.
4. **Statuses:** the complete lists of transaction and refund status values.
5. **Refunds on split payments:** how the refund is debited between the main account and the subaccount. Is there a time limit? Is the processing fee returned? Can a refund be identified by a merchant reference?
6. **Settlement:** the subaccount settlement schedule and its first-payout hold, and how Kintovo can confirm that the professional's share was **paid out** (so that the funding can move to `PAID_TO_PROFESSIONAL`).
7. **Fees and VAT:** current Nigerian pricing, the cap, whether the fee is charged on the full amount when split, transfer and refund fees, and stamp duty.
8. **Sandbox:** test cards and banks for success, failure and pending; `bank/resolve` limits in test mode; any differences between sandbox and live.
9. **Idempotency and limits:** rate limits; behaviour on a retried `initialize` and `refund`.
10. **Data protection:** the data processing agreement, retention and deletion, subprocessors, data location, security certifications, and incident notification.

### Prembly
1. **Data protection:** the DPA, NDPA compliance, retention and deletion of submitted IDs and images (including sandbox), subprocessors, data location (in or outside Nigeria), ISO 27001 or similar, and breach notification.
2. **Pricing:** per-check prices (BVN basic, NIN basic, CAC basic, liveness or SDK session, AML), whether `01` not-found results are charged, and minimum wallet funding.
3. **Contradictions in the docs:**
   - AML paths (`/api/aml_screening/` vs `/aml-screening/sanction|pep/`);
   - balance codes (`03` vs `04`);
   - verification statuses (`VERIFIED`/`NOT-VERIFIED` vs `FAILED`/`ATTENTION_REQUIRED`);
   - the NIN basic response (it includes a photo).
4. **SDK:** how to launch the hosted widget with `user_ref`, the configuration identifier, and whether the session result includes the identity number type. Can the widget perform BVN or NIN plus liveness in one flow?
5. **Liveness:** recommended confidence thresholds, and whether passive or active liveness is used.
6. **Production onboarding:** the documents needed for organisation verification, the IP allow-list, and live webhook URLs.
7. **Reliance:** what Prembly's "verified" result legally establishes, and what Kintovo may rely on for its own obligations. This is **for counsel**.
8. **Licensing:** the SDK repositories are GPL-3.0. Kintovo's integration doesn't use them (server API plus the hosted widget), but the licence of the browser widget must be confirmed before any front-end use.

## 7. Production-readiness gaps (not done; each needs approval)

1. **Live credentials and contracts:** no live keys, no signed agreements, no DPAs. Both providers' production onboarding is outstanding.
2. **Compliance policy:** the KYC policy (which checks, liveness thresholds, AML, validity period, retention of check history) must be approved by the founder with counsel. The current values are defaults only.
3. **Product screens:** none yet for KYC, KYB, payout accounts, "Pay milestone", refunds or the admin review queue. The services and server-side checks exist; the screens are the next step and need design approval.
4. **Scheduling:** collection reconciliation and the provider-event retry sweep aren't scheduled yet.
5. **Payout confirmation:** `PAID_TO_PROFESSIONAL` needs Paystack's settlement data (question 6).
6. **Refund accounting:** `REFUND_RECOVERABLE` reflects an assumption about split refunds until Paystack answers question 5.
7. **Webhook scheme:** confirm Paystack's current signature header (question 3) before enabling sandbox webhooks against a real Paystack account.
8. **Payment model:** `payment_model` stays unset. Enabling pay-after-approval in production is a separate founder decision, and so is the commission rate (DR-003).
9. **Escrow:** unchanged; it depends on the Payscrow and other answers (`22`, `23`).

## 8. Branch and commits

Branch `stage5b-paystack-prembly-sandbox`, from `main` at `01961c3`. Pushed to GitHub for the founder to review, open a pull request and merge. **Merging applies the migration in §3 to production.**

## 9. Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `eslint .` | 0 errors; 10 warnings, the same pre-existing ones as on `main` (none in new files) |
| `npm test` | **156 tests, 156 passed, 0 failed** (134 before, plus 19 sandbox database tests and 3 pure tests) |
| `prisma migrate deploy` (local) | Applied |
| `prisma migrate diff` (schema vs database) | No difference |
| `check-migrations.mjs main` | Passed (18 migrations; no destructive statements) |
| `next build` | Succeeded; `/api/webhooks/paystack` and `/api/webhooks/prembly` compiled |
| Network calls during tests | Only to the in-test fake hosts; any other host fails the test, and none was called |

## 10. Confirmation

- **No real money was moved.** No payment, refund, subaccount or bank resolution was made with Paystack, sandbox or live.
- **No real identity check was performed.** No identity data was sent to Prembly, sandbox or live; test data was used only with in-process fakes.
- **No provider was contacted, and no account was created.** No production setting, payment model or commission rate was changed.
