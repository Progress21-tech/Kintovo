# Payment audit and first sandbox fixes

Reviewed main at a0a57d5 against DR-002, DR-004 and [the previous cross-check](32-payment-crosscheck-2026-12-08.md). This is a source review with local PostgreSQL and simulated provider responses. No provider credentials, deployed settings, real balances or bank settlements were inspected.

## What already works

- **Direct payment.** An approved milestone can become due under PAY_AFTER_APPROVAL. Paystack hosted checkout uses the agreed professional amount and separate platform, VAT and processor charges. Verification records collection. Finance confirms professional settlement separately. See [collections](../../src/server/finance/collections.ts) and [funding](../../src/server/finance/funding.ts).
- **Wallet.** WALLET uses Paga accounts, a compensation obligation, an outbox worker and a reviewed withdrawal. The worker also handles eligible creator obligations. [Campaign actions](../../app/workspace/campaigns/actions.ts) create distinct obligations for fixed compensation and approved bonuses. An obligation does not establish payment.
- **Recovery.** The existing system includes signed events, provider verification, suspense entries, duplicate handling, refund tracking and reconciliation. These have different controls by provider. The escrow adapter is separate from Paystack.
- **USD.** The previous critical finding is contained. The [callback](../../app/api/webhooks/paga/usd/route.ts) acknowledges old requests without crediting balances. The worker skips old top-ups and the funding screen permits a historical status check. Keep this paused until authenticated settlement evidence is available.

## Changes and review cases

| Finding | Change | Expected result |
| --- | --- | --- |
| Finance could start or retry a Paga transfer outside automatic eligibility checks. Direct funding could be created after a wallet transfer. | Both paths lock the same milestone during record creation and check for the other record. Staff and service paths check wallet eligibility. | A prior wallet transfer, even unresolved, blocks creating direct funding. Direct funding blocks wallet dispatch. Existing receipts can still reconcile after a model change. |
| A saved checkout URL bypassed current eligibility and holds. | Resume through the authorised server action. Recheck payment mode, verification, hold and current payout account. Serialize attempt preparation and block fresh checkout while a previously failed payment verifies as pending. | A held payment cannot resume through the UI. A valid retry reuses its attempt. Previously issued external URLs are not revoked by this change. |
| A success could lack the intended Paystack subaccount. | Require matching verification reference, recipient, currency and amount. Reject unrelated references. Hold mismatches and avoid posting foreign amounts as NGN. Preserve quarantined attempts on repeat success. | Missing recipient evidence requires Finance review. A reversal is shown separately from a failed checkout. No automatic refund promise. |
| Refund retries could return another request by key alone. | Validate the funding or duplicate attempt and any explicit amount on replay. | Conflicting requests fail before provider submission. Matching retries reuse the stored refund. |
| Paga approval allowed the requester to review and a personal destination could belong to another user. | Require an independent reviewer and the correct personal bank record. Include the request amount, currency, owner and bank ID in the conditional approval update. | Reject before charging if the request changed or the reviewer or destination is ineligible. |

## Outstanding before any live rollout

1. Get provider confirmation of split evidence, payout status queries, idempotent transfer retries, reversals and settlement reports. A missing Paystack split field now blocks automatic collection recognition. Reconcile any hold against authenticated provider records before allowing further payment. Never resend solely because a response was lost.
2. Validate real bank-holder identity against verified personal and business legal names. Matching a stored bank record to a user does not prove legal ownership. Review callbacks and independent settlement checks with Paga.
3. Approve wallet fee collection, VAT and transfer charges, creator bonus reversals, post-settlement refund recovery and chargeback accounting. No fee rate or payout policy was introduced here. No automatic migration between payment methods.
4. Recheck tester isolation across verification and background jobs, wallet totals beyond history limits and multi-party access. Run an authorised provider sandbox walkthrough for both methods, including disputed, refunded and interrupted transactions, before considering live use.

## Verification

Use the repository CI workflow with a disposable PostgreSQL database and no live keys. The added cases are in finance-db.test.ts, providers-sandbox.test.ts and wallet.test.ts. They exercise both directions of the funding exclusion, staff retry, concurrent verification, failed-to-pending checks, missing recipients, incorrect reference and currency, reversals, refund replay and withdrawal review. Provider behaviour in these tests is simulated. No migration, production feature switch or credential change is required.
