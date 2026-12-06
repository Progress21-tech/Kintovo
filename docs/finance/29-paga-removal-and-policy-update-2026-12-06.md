# Paga removal, Terms and Privacy update, form borders (6 December 2026)

Founder request: remove Paga entirely from the application, update the Terms (no "draft" labels anywhere), and make the ID-number and bank-number boxes grey instead of black.

## 1. Paga removed from the application

Paga was the wallet provider of the earlier model, retired by DR-002. Pay-after-approval through Paystack replaces it.

**Removed:**
- **Screens:** "Wallet & payouts" (`/workspace/earnings`) and "Add funds" (`/workspace/funding`).
- **Finance operations:** the withdrawal review and the Paga reconciliation buttons.
- **Admin pages:** the Paga callback table, plus the withdrawal counters on the admin and operations overviews.
- **Webhook routes:** `/api/webhooks/paga/{accounts,payouts,usd}`.
- **Server modules:** `paga.ts`, `paga-accounts.ts`, `paga-bank-vault.ts`, `paga-compensation.ts`, `paga-payouts.ts` and `paga-legacy.ts`, with their tests.
- **Background jobs:** account provisioning at sign-up and when an organisation is created, automatic compensation transfers, bank payouts, USD top-ups, and the recovery sweep.
- **Provider adapter:** the Paga status adapter in the provider registry.
- **Shadow ledger:** the Paga settlement and wallet-movement rules, and the wallet comparison.
- **Health checks:** Paga account provisioning, compensation transfers, withdrawals and payouts, and USD collections.
- **Configuration:** the Paga variables in `.env.example` and `docker-compose.yml`.

**Changed:**
- **Compensation obligations** (the record of what is owed when work is approved or a campaign bonus is confirmed) are still created, now with provider `MANUAL`: Finance settles them outside Kintovo and records the result. Older records show "Earlier provider (retired)".
- **Old queued Paga jobs:** any still waiting in the queue are closed as skipped ("This payment provider was removed"). Nothing is retried and no alert is raised.
- **Ledger reconciliation:** outstanding payables are now the live obligations without a posted settlement entry. Settlement entries posted earlier stay as history.

**Kept on purpose: the database tables.**
- The `Paga*` tables, the withdrawal tables and their schema models are **not dropped**.
- Dropping them would permanently delete historical finance records. Migrations auto-apply to production on merge, so the deletion couldn't be undone.
- The application no longer reads or writes them.
- To remove them later: export and archive the rows first, then ship a separate migration that drops the tables. That migration needs its own founder approval.

## 2. Terms of Service and Privacy Notice (version 2026-12-06)

Both documents were rewritten for the current service, without "draft" labels. The "drafts pending legal review" wording was also removed from the sign-up form, the consent page and the site footer.

**Terms:**
- Identity verification through Prembly (BVN/NIN with a live photo check; CAC with director match).
- Pay-after-approval through Paystack: the professional receives the full amount; the fee, any VAT and the processing charge are added on top; not escrow.
- Settlement to a payout account in the verified name.
- Refunds, disputes and chargebacks.
- Payments currently in test mode for test accounts only.

**Privacy:**
- What identity data is and isn't stored (no ID numbers, photos or full bank numbers).
- Paystack, Prembly, Vercel and Neon as providers, with processing in the United States.
- The legal bases, retention, security, breach notification, and rights under the Nigeria Data Protection Act 2023 (NDPA).

**Effect on users:** the version changed, so every signed-in user is asked to accept the new documents once before continuing.

**Counsel review:** the documents describe the product accurately, but they were written without a lawyer. The founder should still have counsel review them before live payments, especially on liability, governing law and refund terms.

## 3. Form borders

The verification and review forms styled their text areas but not their single-line inputs and dropdowns, which fell back to the browser's black border.

- They now use the site's grey border (`#d9d4ca`), with the same orange focus ring as other forms.
- This covers the BVN/NIN, account-number and CAC-number boxes, and the review decision dropdowns.

## 4. Verification

Results are in the pull request description.
