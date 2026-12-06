# Payout-account review and the production sandbox (6 December 2026)

**Scope:**
1. Audit item **M16**: there was no way to approve a payout account sent to review.
2. **Founder decision (6 December 2026):** run the Paystack and Prembly **sandbox** on the production deployment (kintovo.xyz) while no live keys exist, instead of only on Preview.

Branch `payout-review-and-production-sandbox`, from `main` at `62d1cf4`.

**Still sandbox only:**
- Live keys are still refused.
- No real money moves: Paystack test mode and Prembly sandbox only.
- The mock escrow provider is still refused in production.
- No commission rate is decided (DR-003 is still open).

## 1. Production sandbox: how it is contained

Production now has a switch, `KINTOVO_PRODUCTION_SANDBOX=true`, which is **off by default**. With it on, the sandbox runs in production **only for named testers**, listed in `SANDBOX_TESTER_EMAILS` (comma-separated emails).

| Risk if the sandbox simply ran in production | How it is contained |
|---|---|
| Real users see the test screens and type their **real BVN/NIN** into a sandbox. The founder's brief forbids this. | The screens, navigation links and actions show only to listed testers (`sandboxFeatures(user)`). Everyone else sees exactly what they see today. |
| The global `payment_model` setting would make **every real agreement** require KYC/KYB before acceptance. Real users can't do that, so they would be blocked. | The payment model applies only when the professional **and every member** of the business are testers (`inSandboxPaymentScope`). Real agreements are unaffected. |
| A test `platform_fee` would be **snapshotted onto real milestones**, effectively setting a commission rate before DR-003. | The fee setting is scoped in the same way. Real milestones get no fee snapshot. |
| Sandbox "verified" results could unlock real financial actions. | Sandbox results count only while the switch is on, and only testers can create them. Switching it off makes every sandbox result "not started" again. |
| Test records mixed into production data | Every record created is tagged `environment = SANDBOX`, and the testers are known accounts. |

Unchanged:
- Background jobs and webhooks run for the testers' records (`sandboxProviders()`).
- Webhooks still verify the signature and confirm every event with the provider's API.
- On Preview and locally, everything behaves as before (everyone may test).

**Turning it off:** first **delete the `payment_model` and `platform_fee` settings** from the production database. Without the switch they would apply to every real user. Then remove `KINTOVO_PRODUCTION_SANDBOX` (or set it to `false`) and redeploy. The screens disappear, provider calls and webhooks are refused, and sandbox verifications stop counting.

**Remaining risk (accepted):**
- Testers use real production accounts, so their test verifications and payments sit in the production database alongside real data, tagged SANDBOX.
- A tester who also works with real users is treated as real in those engagements, because every party must be a tester.

## 2. Payout-account review (M16)

When the bank's account name doesn't match the person's verified ID name, the account goes to review. This always happens with Prembly's sandbox sample names.

**At registration:**
- The Paystack subaccount is created straight away under a neutral name (`Kintovo payout <bank>-<last4>`).
- The account number is still never stored, and the bank's name is still never kept (H6).
- The account stays `REQUIRES_REVIEW` and is **never used**: payments go only to `ACTIVE` accounts.

**Review screen:** new page **Finance → Payout account review** (`/workspace/operations/payout-accounts`), for **Finance or Admin**.
- **Approve:** the account becomes `ACTIVE` (or `PENDING` if no subaccount exists) and replaces the person's previous active account. Their bank account counts as verified.
- **Reject:** the account becomes `DISABLED` and is never used.
- **Rules:**
  - A reason is required, and it goes into the audit log with the decision.
  - Nobody can review their own account (this covers M14 for payout accounts).
  - Approval is refused if the person's identity verification no longer allows bank changes.
  - Two reviewers deciding at once can't both apply a decision.
- **Limitation:** the reviewer can't see the bank's name (H6), so the screen tells them to ask the person for evidence, such as a bank statement, before approving.
- **Not done:** a rejected account's subaccount is not deactivated at Paystack. It is never used by Kintovo. Deactivating it needs Paystack's subaccount-update API, which is not yet integrated.

## 3. Files

| Area | Files |
|---|---|
| Production sandbox switch | `escrow-provider.ts` (`productionSandboxEnabled`, `sandboxCallsAllowed`); `provider-http.ts`; both webhook routes |
| Tester scope | `sandbox.ts` (`sandboxProviders`, `isSandboxTester`, `sandboxFeatures(user)`, `inSandboxPaymentScope`); every Stage 5B page and action; the workspace layout; the outbox job |
| Payment model and fee scoping | `funding.ts` (`activePaymentModel(client, parties)`); `snapshots.ts`; `engagements/actions.ts` |
| Verification status | `verification.ts` (`strictLiveDeployment`) |
| Payout review | `payout-accounts.ts` (`reviewPayoutAccount`, `payoutAccountsAwaitingReview`, the mismatch path); `app/workspace/operations/payout-accounts/`; `WorkspaceNav.tsx` |
| Configuration | `.env.example` |

No database migration.

## 4. Tests

- **Pure tests** (`finance.test.ts`):
  - tester scoping (case-insensitive emails; no list means nobody; real users see nothing);
  - the switch only matters in production;
  - sandbox verifications ignored in strict production;
  - payment scope (a real professional, a business with a real member, or an empty business are all out of scope; Preview and production-without-the-switch behave as before).
- **Database test M16** (`providers-sandbox.test.ts`):
  - a mismatched account goes to the queue with an unused subaccount;
  - non-staff, short reasons and self-review are refused;
  - approval activates the account, replaces the old one and verifies the bank account;
  - a second decision is refused, and rejection disables the account;
  - approval is refused once the person's verification is restricted.

Results are in §6.

## 5. Founder steps to use it

1. **Vercel → Settings → Environment Variables, Production:** add the same test keys as Preview (`PAYSTACK_SANDBOX_ENABLED`, `PAYSTACK_SECRET_KEY`, `PAYSTACK_SUBACCOUNTS_ENABLED`, `PREMBLY_SANDBOX_ENABLED`, `PREMBLY_SECRET_KEY`, `PREMBLY_PUBLIC_KEY`, `PREMBLY_ORGANISATION_ID`, `KYC_REQUEST_KEY_SECRET`). Then add:
   - `KINTOVO_PRODUCTION_SANDBOX` = `true`
   - `SANDBOX_TESTER_EMAILS` = the tester accounts' emails, comma-separated: an admin, a business owner, a professional.
2. Merge this branch; production redeploys.
3. **Webhooks:** Paystack test webhook `https://kintovo.xyz/api/webhooks/paystack`; Prembly sandbox webhook `https://kintovo.xyz/api/webhooks/prembly`. No protection bypass is needed in production.
4. **Production database (Neon `main`):** set `payment_model` = `{"model":"PAY_AFTER_APPROVAL"}` and a **test** `platform_fee`. Because of the tester scope, these affect only payments where every party is a tester.

## 6. Verification

Run on 6 December 2026 against the local database:

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `eslint app src` | 0 errors; 10 pre-existing warnings |
| `check-migrations.mjs main` | Passed (no new migration) |
| `npm test` | **172 tests, 172 passed, 0 failed** (169 before, plus 3 pure tests and 1 database test; one pure test was rewritten) |
| `next build` | Succeeded; new route `/workspace/operations/payout-accounts` |

The provider tests run against in-test fake servers. They prove the logic, not provider compatibility.
