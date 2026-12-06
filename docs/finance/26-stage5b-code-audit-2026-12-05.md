# Stage 5B code-level audit: Paystack and Prembly sandbox integrations (5 December 2026)

**Audited:** commit `7da3d52`. It is identical to `main` at `6b6c8d7` (merged through pull request #5 on 3 December), so every finding below **applies to `main` today**.

The screens branch `stage5b-sandbox-screens` (`2906f59`, not merged) is referenced where it adds to a finding.

**Status, 6 December 2026:** all Critical and High findings are fixed on branch `stage5b-audit-fixes` (`27`). The Medium and Low items stay open, apart from M4, M5 and L5.

**Rules followed:** no code was changed, nothing was committed, pushed or merged, and no provider was called. Line numbers come from `git show 7da3d52:<path>`.

**Severity:**
- **Critical:** fix before any real sandbox testing.
- **High:** fix before sandbox approval (and before further merges that build on this code).
- **Medium:** fix before production.
- **Low:** improvement or documentation.

**Status:**
- **Confirmed:** visible in the code.
- **Provider:** needs the provider to confirm behaviour.

## 1. Verification run at `7da3d52`

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors. A first run failed on stale `.next/types` left by the screens-branch build; after rebuilding at this commit it gives 0 errors. |
| `eslint .` | 0 errors; 10 pre-existing warnings |
| `check-migrations.mjs main` | Passed (18 migrations, nothing destructive) |
| `prisma migrate diff` (schema vs database) | No drift |
| `npm test` (full suite, run twice) | **154/156.** Both failures are in `src/server/finance-db.test.ts`: "out-of-order provider events…" (line 224; the webhook returned **500 after 40 s**) and, as a knock-on, "an amount mismatch… reconciliation" (line 291; it saw that test's funding as a `STATUS_MISMATCH`). |
| `finance-db.test.ts` alone | **16/16 passed** (4 minutes) |
| `next build` | Compiled successfully. The final page-generation step was cut off by a session restart, so it isn't counted as a full pass. |

**Reading of the test failures:**
- **Not a logic defect:** the same tests pass in isolation, and passed in CI (runs 47055925302 and 47056017559) and locally on 3 December.
- **Cause:** the out-of-order path (`syncFunding`) applies several state moves and their ledger postings in **one interactive transaction**. On this slow local database, under the full suite's load, it exceeded the 20 s transaction limit (`src/server/db.ts:22`).
- **Severity:** that is a Low finding (L8), but it means the suite is timing-sensitive on slow machines.

**Test quality.** The 19 sandbox tests run against fake Paystack and Prembly servers that **I wrote from my own reading of the documentation**. They prove the code behaves as I assumed; they do **not** prove the providers behave that way. Unverified assumptions baked into the fakes:
- the Paystack refund list carries `transaction_reference`;
- the verify response carries `subaccount.subaccount_code`;
- `perPage` paginates `GET /transaction`;
- the `x-paystack-signature` header;
- the Prembly session response shape (`response.user_ref`) and its confidence scale;
- Prembly returning a name that matches the user (its real sandbox returns fixed sample data).

There are **no tests** for:
- concurrent requests;
- a crash between a provider call and the database write;
- rounding across several partial refunds;
- two attempts both succeeding.

## 2. Critical

### C1. The sandbox can't run on Vercel Preview or `next start` (confirmed)
- **Where:**
  - `src/server/finance/escrow-provider.ts:59`: `isProductionDeployment` is true when `VERCEL_ENV === "production"`, **or** when `NODE_ENV === "production"` and `KINTOVO_TEST_RUNTIME !== "1"`.
  - `src/server/finance/provider-http.ts:37,79` refuse every sandbox call when it is true.
  - `src/server/finance/funding.ts:80` calls `getEscrowProvider()` (the escrow mock) for **every** funding, pay-after-approval included.
- **What:**
  - Vercel Preview deployments and `next start` run with `NODE_ENV=production`, so both integrations refuse to run there.
  - With `payment_model` set, accepting an agreement on Preview throws, because the escrow mock refuses production.
  - Pay-after-approval fundings are also labelled with provider `MOCK`.
- **Why it matters:** the plan I gave you ("add test keys to Vercel Preview") **won't work**. The only workaround is `KINTOVO_TEST_RUNTIME=1`, a test-only switch never meant for a deployed environment.
- **Fix:**
  - Gate the sandbox on an explicit environment (for example `VERCEL_ENV` being `preview` or `development`, or a dedicated `KINTOVO_ENVIRONMENT`), keeping production refused.
  - Don't touch the escrow mock when creating pay-after-approval fundings.

### C2. A refund can be sent to Paystack twice (confirmed)
- **Where:** `src/server/finance/collections.ts:201, 210–222`.
- **What:**
  - `submitRefund` sends `POST /refund` for any refund in `REQUESTED` without first claiming it. Concurrent callers (a staff click, the outbox retry, a webhook-triggered sync) can each send it.
  - If the process stops after Paystack accepts the refund but before the database records it, the row stays `REQUESTED`, and the next call sends it again.
  - For `UNCERTAIN` refunds, the lookup (215–219) depends on an unverified list shape (`transaction_reference`, `paystack.ts:69`) and on the list being up to date. **When nothing matches, it sends again** (221).
- **Why it matters:** each repeat refunds real money once live, up to the remaining collected amount.
- **Fix:**
  - Claim the row atomically (for example `REQUESTED` to `SUBMITTING`) before calling Paystack, and treat `SUBMITTING` like `UNCERTAIN`.
  - When the lookup finds nothing, mark the refund `NEEDS_ATTENTION` for Finance instead of resending.
  - Ask Paystack whether a merchant reference can be attached to a refund.

## 3. High

### H1. A second successful payment for the same milestone goes unnoticed (confirmed)
- **Where:** `collections.ts:133–135` (and 153).
- **What:**
  - An attempt marked `ABANDONED` after one hour, or `FAILED`, can later succeed, because the checkout link may still work. `syncPaymentAttempt` then marks it `SUCCEEDED`.
  - If the milestone was already collected through another attempt, the code returns early: no hold, no alert, no ledger entry, no refund.
  - Nothing in the database prevents two successful attempts per funding.
- **Why it matters:** the business can pay twice, and Kintovo wouldn't know.
- **Fix:**
  - Detect a success on an already-collected funding: flag it, hold it, alert Finance, and refund the duplicate.
  - Add a partial unique index allowing one successful attempt per funding.
  - Where possible, stop the old checkout before opening a new one.

### H2. The professional's pay may be reduced, and decision 3 isn't implemented (confirmed; provider to confirm the fee rules)
- **Where:**
  - `paystack.ts:89, 97`: `transaction_charge` is the platform share, with `bearer: "account"`;
  - `collections.ts:65`: platform share = fee + VAT + charges;
  - `funding.ts:81`: business charges are never passed, so they are always 0.
- **What:**
  - Paystack's fee comes out of Kintovo's share, not from a charge the business pays (DR-002 decision 3 says the business bears provider charges).
  - The code allows a platform share of **0** (`paystack.ts:89` only rejects negative values). With a 0% rate, Paystack's fee has nowhere to come from except the professional's subaccount.
  - The split amounts in the verify response aren't checked either.
- **Why it matters:** the professional's agreed amount must never be reduced, and Kintovo's fee and VAT are silently eroded.
- **Fix:**
  - Pass the disclosed processor charge as a business charge.
  - Require the platform share to cover the expected Paystack fee, or refuse the payment.
  - Verify the split in the verify response.
  - Confirm with Paystack how fees fall when the main share is smaller than the fee.

### H3. "Collected" is treated as if the professional had been paid (confirmed)
- **Where:**
  - `collections.ts:141–145`: the fee is recognised as revenue at collection;
  - nothing ever sets `PAID_TO_PROFESSIONAL`;
  - screens branch `app/workspace/payments/return/page.tsx:29` tells the business the professional's share "is settled directly to their bank account".
- **What:** settlement to the subaccount isn't tracked, and Paystack holds a new subaccount's first payout for review.
- **Why it matters:** the business and Finance are told the professional has been paid when they may not have been. A failed or held settlement would go unnoticed.
- **Fix:**
  - Track subaccount settlement (Paystack question 6) before treating a milestone as paid out.
  - Change the return-page wording to "payment received; the professional's share will be settled by Paystack".
  - Decide whether fee recognition should wait for settlement (DR-002 decision 15).

### H4. Someone else's identity can be used to pass KYC (confirmed)
- **Where:**
  - `kyc.ts:114`: the BVN or NIN name is compared with `user.name`, which users can change at any time (`app/workspace/settings/actions.ts:13–16`);
  - `kyc.ts:155–179` and `prembly.ts:103–113`: liveness is never compared with the photo on the BVN or NIN record;
  - `kyc.ts:53–57, 104`: the duplicate key includes the verification id, so one BVN can verify any number of accounts;
  - `payout-accounts.ts:37`: the bank name check uses the same editable name.
- **What:** with someone else's BVN, an attacker sets their profile name to the victim's and completes liveness with their own face. They are then verified as the victim, and can add a bank account in the victim's name.
- **Why it matters:** this defeats the purpose of KYC (fraud, money mules, regulatory exposure).
- **Fix:**
  - Use a face match against the ID photo (Prembly `bvn_w_face` or `nin_w_face`, or a widget flow that does it), and/or an OTP to the BVN-linked phone.
  - Bind later checks to the verified identity: store a keyed fingerprint of the verified name, and lock or re-verify on a name change.
  - Detect one ID used by several accounts (a keyed hash without the verification id).

### H5. Anyone can verify as any company (confirmed)
- **Where:** `kyc.ts:204–234`.
- **What:**
  - KYB passes on a public CAC number plus a matching organisation name. Nothing links the person submitting to the company (for example as a listed director).
  - The organisation name can be changed after verification (`settings/actions.ts:26–34`).
  - Failed CAC attempts are unlimited, and each lookup is billed.
- **Why it matters:** an impostor business could pay professionals while appearing to be a real company.
- **Fix:**
  - Require the submitter to be a CAC director (match against the directors list using the verified KYC name), or a documented authorisation.
  - Lock or re-verify on a name change.
  - Cap attempts.

### H6. Bank account holders' names can be looked up (confirmed)
- **Where:**
  - `payout-accounts.ts:32–43`: any account number can be resolved; on a mismatch, the third party's name is **stored**;
  - the screens branch shows it back (`app/workspace/verification/page.tsx:96`).
- **What:** a verified user can enumerate account numbers and learn who owns them, a classic step in payment fraud. There is no rate limit.
- **Why it matters:** this exposes other people's data, and breaches data minimisation (NDPA).
- **Fix:**
  - Don't store or show the resolved name on a mismatch; say "the account name doesn't match".
  - Rate-limit lookups per user.

### H7. Reconciliation can miss transactions and report false differences (confirmed in code; provider to confirm the parameter)
- **Where:**
  - `paystack.ts:130–141`: paging uses `perPage` (the OpenAPI spec uses `per_page` for `GET /transaction`) and stops when a page has fewer than 100 rows;
  - `collections.ts:300`: Kintovo's side is filtered by local `createdAt`.
- **What:**
  - If Paystack ignores `perPage`, its default page size (likely 50) ends the loop after one page.
  - Payments created just outside the window but paid inside it show up as "missing locally". Refunds on older payments show up the same way.
- **Why it matters:** missed real differences, and noise that hides them.
- **Fix:**
  - Use the documented parameter and continue until the reported page count is reached.
  - Match both sides on the same date field, with overlapping windows and de-duplication.

## 4. Medium

| # | Where | Finding | Fix | Status |
|---|---|---|---|---|
| M1 | `paystack.ts:164–171` | Webhook signature scheme taken from secondary sources. Paystack may now send `Paystack-Signature` (a `whk_` secret) instead. | Confirm with Paystack and support the current scheme. The verify-first design means a wrong scheme only delays updates. | Provider |
| M2 | `collections.ts:121` | The subaccount check is skipped when verify doesn't return a subaccount | Require the field (or check the split data) | Provider |
| M3 | `paystack.ts:102`, `collections.ts:82–84` | After a timeout plus `duplicate_reference`, the checkout link is lost, and the business waits an hour for "abandoned" | Store the link before returning, or open a new attempt with a new reference | Confirmed |
| M4 | `funding-ledger.ts:99`; `collections.ts:245–251` | Several partial refunds round half-up separately, so the reversed fee may differ from the fee by a kobo, while the final step records the **whole** fee as reversed | Make the last refund reverse the exact remainder | Confirmed |
| M5 | `funding-ledger.ts` (`collectedEntries`) | Business charges, once added, aren't recorded in the ledger | Post them, and reconcile against Paystack settlements | Confirmed |
| M6 | `collections.ts:185` | Partial refunds are allowed after `PAID_TO_PROFESSIONAL`, with an unconfirmed "recoverable" assumption | Block them, or require a Finance approval step until Paystack confirms how split refunds are debited | Provider |
| M7 | `collections.ts:278–285` | Dispute and chargeback events (`charge.dispute.*`) only re-verify the payment; `CHARGED_BACK` is never set | Handle disputes and chargebacks explicitly | Confirmed |
| M8 | `prembly.ts:137` | A session's webhook is de-duplicated by session id, so a later update to the same session is dropped | Include the status or timestamp in the event id, or always re-read the session | Confirmed |
| M9 | `prembly.ts:110` | The confidence scale is guessed (values ≤ 1 are treated as fractions) | Confirm the scale with Prembly | Provider |
| M10 | `prembly.ts:74` | A wrong or expired Prembly key shows users "try later" (`PENDING`), with no operations alert | Raise an alert (audit and Sentry) on 401/403 | Confirmed |
| M11 | `kyc.ts:104–110` | A double click can call Prembly twice (a billed lookup) before the duplicate key is saved | Insert a pending check row (claim) before calling | Confirmed |
| M12 | `kyc.ts` (liveness flow) | Liveness can't be completed in the sandbox until the widget launch (`user_ref`) is known | Get Prembly's widget set-up (question 4) | Provider |
| M13 | `kyc.ts:114` with the Prembly sandbox | The sandbox returns fixed sample data, so every sandbox BVN or NIN check will be `NAME_MISMATCH` and go to review | Plan the test cases accordingly (a review-path test); don't loosen matching | Provider |
| M14 | `kyc.ts:242–256` | An admin can decide their own verification (no second person) | Refuse self-review; consider a second approver for VERIFIED decisions | Confirmed |
| M15 | Migration lines 177, 180 | Deleting a user deletes their KYC check history and payout accounts | Counsel: KYC and AML record retention (often 5 years). Restrict or anonymise instead of cascading. | Counsel |
| M16 | `payout-accounts.ts:40–43` | A payout account in review has no approval path | Add it to the review queue | Confirmed |
| M17 | `provider-events.ts:28, 113–120` | Unknown-reference events are retried on every sweep, and for Prembly each retry calls the API | Stop after N tries and park for Finance | Confirmed |
| M18 | Webhook routes | No rate limit or IP allow-list | Add a rate limit, and Paystack's IP allow-list once confirmed | Confirmed |

## 5. Low

| # | Where | Finding |
|---|---|---|
| L1 | `provider-http.ts:84–94` | The timeout covers the request but not reading the response body |
| L2 | `collections.ts:117` with `paystack.ts:111` | Verifying an attempt Paystack never received returns 404, so the sync job retries until it dies |
| L3 | `collections.ts:194` | The error message mixes "₦0.01" with an amount in kobo |
| L4 | `payout-accounts.ts:48–58` | A subaccount created at Paystack is orphaned if the database write then fails |
| L5 | `payout-accounts.ts:48` | Kintovo's internal user id is sent to Paystack in the subaccount description |
| L6 | Migration | No database constraint stops refunds exceeding the payment (the application enforces it) |
| L7 | `verification.ts` (`effectiveStatus`) | A verification with no environment recorded counts as non-sandbox (conservative handling would be safer) |
| L8 | `funding.ts` (`syncFunding`) and `src/server/db.ts:22` | A multi-step catch-up runs in one transaction, and can exceed the 20 s limit on a slow database (the cause of the two test failures). It's fine on Neon, but worth splitting or measuring. |

## 6. Database and migration (`20261203180000_stage5b_sandbox_providers`)

- **Expand-only:**
  - five new tables;
  - three new `FinancialVerification` columns (`attempts` defaults to 0; `environment` and `level` are nullable);
  - six enums.

  Nothing is dropped or retyped, and existing rows are unaffected.
- **Already applied to production** on 3 December (`schema: current`). The tables are empty there.
- **Deletion behaviour:**
  - `PaymentAttempt` → `MilestoneFunding` and `PaymentRefund` → `PaymentAttempt`: `RESTRICT` (financial records can't be cascade-deleted).
  - `PayoutAccount` → `User`: `CASCADE`.
  - `FinancialVerificationCheck` → `FinancialVerification`: `CASCADE` (see M15).
- **Uniqueness:** unique on attempt `reference`, refund `idempotencyKey` and `providerRefundId`, `(provider, subaccountCode)`, and check `requestKey`. Indexes cover status scans.
- **Amounts:** BigInt minor units. CHECK constraints: recipient + platform share = amount; amounts positive; last 4 digits exactly; confidence 0–100.
- **Rollback:** dropping the new tables, columns and types loses only sandbox data (none in production). There is no automated down-migration (Prisma is forward-only).
- **Missing:** a unique "one successful attempt per funding" (H1) and "refunds ≤ amount" (L6).

## 7. What is confirmed good

- **Secrets:**
  - keys are read only on the server;
  - only test prefixes are accepted, and live keys are refused (`provider-http.ts:36–43`, `paystack.ts:80`, `prembly.ts:57–59`);
  - every call re-checks for production (`provider-http.ts:79`).
- **No sensitive logging:** the call log has no bodies, headers, query strings or secrets (`provider-http.ts:62–72`). BVN and NIN numbers are never stored, and only a hash of each webhook body is kept.
- **Sandbox results can't unlock production:** a `SANDBOX` verification counts as `NOT_STARTED` in production (`verification.ts`, `effectiveStatus`).
- **Escrow is refused** for collection and refund (`collections.ts:35–37, 55, 184`).
- **Webhooks are never trusted on their own:** Paystack's verify API and Prembly's secret-key session lookup decide.
- **The ledger stays balanced:** entries are validated per asset (`validateJournal`), use fixed idempotency keys, and the professional's share never passes through a Kintovo ledger balance.

**Attempts to abuse the system, summarised:**

| Goal | Possible? |
|---|---|
| Mark yourself verified | **Yes**, through H4 (someone else's BVN), H5 (any company), or M14 (an admin reviewing themselves) |
| Change payment status | **No**: forged webhooks need the secret key, and even then only trigger a verify call |
| Change another user's records | **No direct route found.** A forged Prembly webhook only makes Kintovo re-read a real session for its own owner. |
| Learn other people's data | **Yes**, through H6 (bank account names) |

## 8. Decisions

**1. Safe to start real sandbox testing? Not yet.**
- C1 prevents it on Preview anyway. C2 must be fixed before refunds are exercised.
- Fix both (a small, contained change), then test with Paystack and Prembly test keys on a Preview deployment.
- Expect every Prembly sandbox ID check to go to review (M13).

**2. Safe to merge into `main`?**
- **The services are already in `main`** (pull request #5). Nothing is enabled, and production refuses them, so nothing is exposed today.
- Fix C1, C2 and H1–H7 in one fix pull request **before turning any sandbox flag on anywhere**.
- **Don't merge the screens pull request (`2906f59`)** until:
  - the return-page wording is corrected (H3);
  - the third-party account-name display is removed (H6);
  - it's rebased on the fix pull request.

**3. Before production activation:**
- Written answers from Paystack and Prembly (`24` §6);
- counsel, and an approved KYC policy and record-retention policy (M15);
- identity binding: a face match or a BVN-phone OTP, and protection against name changes (H4);
- a company–director link for KYB (H5);
- settlement tracking (H3) and duplicate-payment handling (H1);
- fee and charge handling that never reduces the professional (H2);
- live contracts and DPAs, production onboarding, and the DR-003 rate;
- a separate founder approval naming the provider, the limits and the pilot businesses.
