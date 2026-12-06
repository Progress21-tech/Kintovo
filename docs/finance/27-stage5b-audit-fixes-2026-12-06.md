# Stage 5B audit fixes: Critical and High (6 December 2026)

**Scope:** the 2 Critical and 7 High findings of the code audit (`26`), on branch `stage5b-audit-fixes`, made from `main` at `329ae85` (which includes the services from pull request #5 and the screens from pull request #6).

**Still sandbox only.** Nothing is enabled in production; the payment model and commission rate are unchanged; no provider was called.

## 1. What changed, finding by finding

| Finding | Fix | Where |
|---|---|---|
| **C1:** the sandbox couldn't run on Vercel Preview | Production is now decided by Vercel's own `VERCEL_ENV` when present: `production` is production, while `preview` and `development` are not, so the sandbox can run on Preview deployments. Elsewhere, `KINTOVO_ENVIRONMENT=production` forces production, `KINTOVO_ENVIRONMENT=sandbox` allows a local production build, and otherwise `NODE_ENV=production` still counts as production (fail-safe). Pay-after-approval fundings no longer touch the escrow mock (provider `PROCESSOR`). | `escrow-provider.ts` (`isProductionDeployment`); `funding.ts` (`createFundingForMilestone`) |
| **C2:** a refund could be sent twice | A refund is **claimed** (`REQUESTED` → `UNCERTAIN`, with a follow-up job) in its own transaction before Paystack is called, so only one caller ever sends it; a crash leaves it `UNCERTAIN`, never `REQUESTED`. An `UNCERTAIN` refund is **never re-sent**. It is looked up in Paystack's refund list; if it isn't found within 30 minutes it becomes `NEEDS_ATTENTION`. Finance then either **links** the refund it finds in the Paystack dashboard (checked against Paystack's API: same payment, same amount) or **marks it not sent** with a reason. | `collections.ts` (`submitRefund`, `resolveUncertainRefund`, `resolveUnconfirmedRefund`); Milestone collections screen |
| **H1:** duplicate payment unnoticed | Success handling is serialised per funding with a lock. A second successful attempt for an already-paid funding becomes **`DUPLICATE`**: the funding is held (`DUPLICATE_PAYMENT`), the money is parked in `DUPLICATE_PAYMENTS_OWED` (never revenue), and Finance is alerted. Finance refunds the duplicate in full, and the hold clears once it is refunded. Before a new attempt replaces a failed or abandoned one, the old attempt is **re-checked with Paystack**; if it went through, no new checkout opens. | `collections.ts` (`syncPaymentAttempt`, `initiateCollection`, `refundDuplicatePayment`); `funding-ledger.ts`; screens |
| **H2:** professional could be underpaid; decision 3 not implemented | Pay-after-approval fundings now carry a disclosed **"Payment processing" charge** paid by the business. It is grossed up so it covers the processor's fee on the whole payment (`processor-fees.ts`). A payment is refused if Kintovo's split share wouldn't cover the expected fee. If Paystack's actual fee is larger than Kintovo's share, the funding is held (`PROCESSOR_FEE_EXCEEDS_SHARE`). The charge is recorded in the ledger (`PROCESSOR_FEE_RECOVERIES`) and reversed pro rata on refunds (this also closes M5). | `processor-fees.ts` (new); `funding.ts`; `collections.ts`; `funding-ledger.ts` |
| **H3:** "collected" treated as "paid out" | **Finance confirms settlement** with Paystack's settlement reference before a milestone becomes `PAID_TO_PROFESSIONAL`. Reconciliation flags collected payments not confirmed after 3 days (`SETTLEMENT_UNCONFIRMED`). The return page no longer tells the business the professional "is settled"; it says payment was received and settlement follows Paystack's schedule. | `collections.ts` (`confirmProfessionalSettlement`, `reconcileCollections`); return page; Milestone collections screen |
| **H4:** someone else's identity could pass KYC | (1) The default policy now **requires a face match against the ID photo**. Until a provider face match is integrated, that step is done by an admin in review (`FACE_MATCH_REQUIRED`), so no individual reaches `VERIFIED` on liveness alone. (2) **One ID, one account:** a keyed hash of the ID (without the verification) is stored on each check, and an ID already accepted or under review for another account goes to review **without a billed call** (`ID_ALREADY_USED`). (3) The **official name on the ID** is kept as keyed word hashes (`verifiedNameTokens`), and the payout-account check compares the bank's name with it, never with the editable profile name. | `kyc.ts`; `payout-accounts.ts`; schema |
| **H5:** anyone could verify as any company | The submitter must be **individually verified** and must match one of the **CAC-listed directors** (against their verified ID name), otherwise it goes to review (`SUBMITTER_NOT_LISTED_DIRECTOR` or `NO_DIRECTORS_RETURNED`). Failed CAC attempts are capped (then review). **Renaming a verified business** sends it back to review. | `kyc.ts` (`submitBusinessVerification`, `onOrganisationRenamed`); settings action |
| **H6:** bank-account names could be looked up | On a name mismatch, the bank's name is **neither stored nor shown**. Bank lookups are **limited to 5 per person per day**. Kintovo's internal user id is no longer sent to Paystack (this also closes L5). | `payout-accounts.ts`; verification screen |
| **H7:** reconciliation could miss pages and report false differences | Pages are read until Paystack's reported page count, sending the documented `per_page` (and `perPage` for refunds). A transaction or refund just outside the window is **looked up before it is reported as missing**. | `paystack.ts` (`paged`); `collections.ts` (`reconcileCollections`) |

Also fixed along the way: **M4**. When a payment is refunded in full across several partial refunds, the last refund reverses exactly what remains of the fee, VAT and charge, so rounding leaves no residue.

## 2. Database

**Migration:** `20261206090000_stage5b_audit_fixes`. It is **expand-only**:
- the enum values `PaymentAttemptStatus.DUPLICATE` and `VerificationCheckType.FACE_MATCH`;
- `FinancialVerification.verifiedNameTokens` (a text array, default empty);
- `FinancialVerificationCheck.identityKey` (nullable, indexed).

Nothing is dropped or retyped. `EXPECTED_LATEST_MIGRATION` is updated. **Merging applies it to production automatically.** It is safe: the new columns have defaults or are nullable, and nothing writes to them in production.

## 3. Tests

New tests in `src/server/providers-sandbox.test.ts` (against the in-test fake servers) cover:
- **C1:** a fallback funding carries the processing charge and never uses the escrow mock;
- **C2:** racing callers send a refund once; a lost response is never re-sent, goes to Finance after the grace period, and is resolved by linking;
- **H1:** a late success blocks a new checkout; a second payment is held, parked, refunded, and its hold released;
- **H2:** a refused split, and a hold when the fee exceeds Kintovo's share;
- **H3:** settlement confirmation, and the flag for unconfirmed settlements;
- **H4:** the face match is required by default; one ID can't verify two accounts; payouts compare with the verified ID name;
- **H5:** an unverified submitter is refused; a non-director goes to review; a rename goes to review;
- **H6:** the daily lookup limit, and no third-party names kept;
- **H7:** every page is read, and records outside the window aren't reported as missing.

Pure tests in `src/server/finance.test.ts` cover the production-gate rules and the processor-fee maths.

Existing tests were updated where the fixes change behaviour on purpose:
- each test user gets its own BVN (one ID per account);
- most tests switch the face-match step off, and one test checks the default;
- the KYB test needs a verified director.

Results are in §5.

**The fake servers still encode my reading of the providers' docs** (`26` §1). These tests prove the logic, not provider compatibility.

## 4. Not done here (Medium and Low, still open)

The other Medium items in `26` §4 remain:
- the webhook scheme (M1);
- split verification (M2);
- the lost checkout link (M3);
- refunds after payout (M6);
- chargebacks (M7);
- Prembly session updates, scale and alerts (M8–M10);
- double-submit KYC (M11);
- the widget (M12);
- sandbox sample data (M13);
- self-review (M14);
- record retention (M15);
- payout review path (M16);
- unknown-event retries (M17);
- webhook rate limits (M18).

The Low items remain too, apart from L5. M12 and M13 need provider answers; M15 needs counsel.

**Using a Preview deployment for sandbox testing:**
- Vercel's Deployment Protection may block Paystack's and Prembly's webhooks to a Preview URL. Use a protection bypass for those two routes, or test webhooks locally with `KINTOVO_ENVIRONMENT=sandbox`.
- With the face-match default, individual KYC ends in admin review. That is expected until Prembly's face match is set up.

## 5. Verification

Run on 6 December 2026 against the local database:

| Check | Result |
|---|---|
| `prisma migrate deploy` and `migrate diff` | Applied; no drift |
| `tsc --noEmit` | 0 errors |
| `eslint .` | 0 errors; 10 pre-existing warnings |
| `check-migrations.mjs main` | Passed (19 migrations; nothing destructive) |
| `npm test` | **169 tests, 169 passed, 0 failed** (158 before, plus 9 database and 2 pure tests) |
| `next build` | Succeeded |

An earlier attempt showed failures because two runs overlapped on the single-connection local database (and the machine slept during one run). The suite was then run alone and passed in full.
