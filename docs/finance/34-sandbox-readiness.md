# Paystack and Paga sandbox handoff

This follows [the payment audit](33-payment-audit-and-sandbox-guards.md). It covers local tests and preparation only. No live processing or provider certification is implied.

## What the owner needs to arrange

Use a dedicated HTTPS staging origin with an isolated test database and test-only users. Keep production secrets and data out of staging. Restrict human access to testers while allowing provider callbacks to reach the signed webhook endpoints. Set AUTH_URL to the HTTPS origin without a trailing slash. Leave KINTOVO_PRODUCTION_SANDBOX off. Provision a buyer with spend approval, a specialist, a creator, and independent Finance and Admin accounts. Use only provider-approved test identities, companies, bank details and cards.

Store test credentials in the staging secret manager. Never send keys, customer information, ID documents or card numbers in chat, a ticket, logs or a PR. Confirm the staging origin, enabled products and availability of test fixtures with the reviewer. An environment with the same isolated configuration must be available to the person running the test.

| Service | Staging settings | Provider configuration |
| --- | --- | --- |
| Paystack | PAYSTACK_SANDBOX_ENABLED=true, PAYSTACK_SECRET_KEY (sk_test_ prefix), PAYSTACK_SUBACCOUNTS_ENABLED=true | Enable test-mode NGN checkout, bank resolution, subaccounts, split evidence, refunds and webhook delivery. Set the test webhook to /api/webhooks/paystack. Allow /workspace/payments/return for checkout returns. |
| Paga | PAGA_ENVIRONMENT=sandbox, PAGA_ENABLE_SANDBOX=true, PAGA_SANDBOX_PUBLIC_KEY, PAGA_SANDBOX_SECRET_KEY, PAGA_SANDBOX_HASH_KEY | Confirm sandbox access to Collect subsidiary accounts, account funding, transfer and charge operations, Business bank validation, deposit to bank and transaction status. Request funded test accounts and provider-approved bank fixtures. Confirm any IP allowlist and callback registration requirements. |
| Paga callbacks | PAGA_ACCOUNT_CALLBACK_URL and PAGA_PAYOUT_CALLBACK_URL | Use the full staging origin plus /api/webhooks/paga/accounts and /api/webhooks/paga/payouts respectively. Do not configure the USD callback. |
| Verification | PREMBLY_SANDBOX_ENABLED=true, PREMBLY_SECRET_KEY (test_sk_ prefix), PREMBLY_PUBLIC_KEY and PREMBLY_ORGANISATION_ID | For end-to-end onboarding, obtain sandbox ID, liveness and CAC fixtures. Configure /api/webhooks/prembly. Use fresh verification records. |
| Application | KYC_REQUEST_KEY_SECRET (32+ random characters), PAGA_BANK_ENCRYPTION_KEY (32 random bytes encoded in base64) | Keep these distinct and stable. Changing either can invalidate name checks or make stored bank details unreadable. |

Run these checks in the configured staging environment. They check formats locally without printing secret values or making network requests.

```sh
node scripts/check-payment-sandbox.mjs paystack
node scripts/check-payment-sandbox.mjs paga
```

## Test one payment method at a time

Use the existing staging settings mechanism. Review outstanding attempts before changing payment_model. Use fresh milestones for each flow. Run the outbox worker on staging. Keep a redacted record of test references, expected amounts in kobo, provider status and matching ledger entries.

1. Verify the test business, its representative and the professional. Confirm independent approval. Test a mismatched holder and an expired verification. A company needs a fresh successful CAC result to supply its legal name hash. Legacy or manually reviewed records without sufficient evidence fail closed. Reordering personal name tokens is allowed. A name match is a consistency check, not independent proof of legal ownership.
2. **Paystack** — set payment_model to `{"model":"PAY_AFTER_APPROVAL"}`. Agree a sandbox-only fee snapshot and review processor fees and VAT before accepting a new agreement. Approve work, pay through hosted test checkout, then verify the amount, currency, reference and split account. Repeat the callback and check that collection and settlement remain separate. Test partial and full refunds on one payment and settlement on another. Request dispute simulation or signed sample events. Missing evidence must remain under review.
3. **Paga** — set payment_model to `{"model":"WALLET"}`. Use an explicitly approved zero-fee test milestone to exercise transfers. Confirm payment is held when a positive platform fee is due. Fund, refresh the authenticated balance, transfer between test wallets, verify both sides, and test fixed and bonus obligations separately. Request withdrawal to the verified bank and observe the 24-hour review period. Use a different reviewer. Confirm a mismatched transaction stays pending and a matching bank status settles once. Check notification retries, reversals and ledger totals.
4. Stop on discrepancies. Do not create a second transfer or charge after an uncertain response. Reconcile using the original reference and provider evidence. Restrict access to the evidence. Disable the sandbox integrations after testing.

## Remaining decisions and constraints

- Confirm commission basis points, minimum and cap, applicable VAT, business-paid provider charges and the approved wallet fee collection method. This change sets no commercial rate. New wallet transfers with a positive fee or incomplete positive fee calculation are blocked. A missing historical rate does not establish an approved zero rate.
- Confirm how to recover a refund after settlement, resolve chargebacks and reverse paid creator bonuses. Paystack disputes are held for Finance, including resolution notifications. No automatic debit or release occurs. Post-settlement refunds and settlement with refund history require a separate recovery process.
- Verify provider response fields and retry contracts against actual sandbox responses. Account callbacks rely on signed evidence. They invalidate balance snapshots until refreshed. Bank payout settlement additionally requires authenticated status. A missing signed deposit reference or a mismatched transaction ID needs investigation. Unconfirmed Paga charges and transfers require reconciliation, not blind resubmission.
- Keep USD wallet funding paused. Require authenticated evidence of settled NGN amount, currency, reference and recipient before enabling credit. No live launch, new provider approval, production tester expansion or automatic dispute resolution is included.
