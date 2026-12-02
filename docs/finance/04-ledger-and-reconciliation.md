# D. Financial ledger and reconciliation specification

## 1. Decision: double-entry, per-asset, and not a wallet

A double-entry ledger is appropriate. Every event changes at least two accounts, and imbalances show up as errors rather than as missing money. Kintovo already has the tables in shadow mode (`LedgerAsset`, `LedgerAccount`, `JournalEntry`, `LedgerPosting`; `src/server/ledger.ts` refuses unbalanced entries per asset).

**The ledger records obligations and what providers report. It is not money.**
- No ledger account is a customer balance, wallet, escrow or stored value.
- Accounts named for a provider (`PROVIDER_CLEARING:<provider>`) mirror what the provider says it holds or settled for Kintovo's own merchant account. They do not claim Kintovo controls third-party funds.
- The UI must never show users a "balance" derived from the ledger, unless counsel approves a structure that allows it.

## 2. Chart of accounts (per asset; one row per owner where noted)

| Account | Type | Meaning |
|---|---|---|
| `BUSINESS_RECEIVABLE:<org>` | Asset | Amount the business owes Kintovo-facilitated payees, per due obligation |
| `PROVIDER_CLEARING:<provider>` | Asset | Collections the provider has confirmed but not yet settled |
| `KINTOVO_SETTLEMENT:<provider>` | Asset | Kintovo's own merchant balance at the provider (its commission share) |
| `TALENT_PAYABLE:<user>` | Liability | Owed to a professional or creator after confirmed collection |
| `TALENT_PAID:<user>` | Contra-liability or memo | Settled to talent by the provider |
| `PLATFORM_REVENUE:COMMISSION` | Revenue | Commission earned on confirmed collections |
| `PROVIDER_FEES:<provider>` | Expense or recoverable | Fees charged, by type |
| `FX_DIFFERENCE` | Gain or loss | Difference between expected and actual conversion |
| `REFUNDS_PAYABLE:<org>` | Liability | Approved refunds not yet completed |
| `CHARGEBACKS:<provider>` | Loss or receivable | Chargeback amounts pending outcome |
| `SUSPENSE` | Temporary | Unmatched or incorrect amounts awaiting Finance |
| `ADJUSTMENTS` | Equity or expense | Manual corrections, always with approval and reason |

The existing projector already maintains payable and wallet accounts in shadow mode. The accounts above extend it; they don't replace it.

## 3. Accounting events (Model A example; amounts in minor units of one asset)

| Event | Debit | Credit | Trigger |
|---|---|---|---|
| Milestone becomes payable (DR-001: the fee is charged on top) | `BUSINESS_RECEIVABLE` = milestone + platform fee | `TALENT_PAYABLE` = **full milestone amount** + `COMMISSION_PENDING` = platform fee | Obligation created |
| Collection confirmed by provider | `PROVIDER_CLEARING` gross | `BUSINESS_RECEIVABLE` gross | Verified webhook **and** status query |
| Commission recognised | `COMMISSION_PENDING` | `PLATFORM_REVENUE` | Same confirmation |
| Provider fee charged | `PROVIDER_FEES` | `PROVIDER_CLEARING` | Provider report or response |
| Split settled to talent | `TALENT_PAYABLE` | `PROVIDER_CLEARING` | Provider settlement record |
| Kintovo share settled | `KINTOVO_SETTLEMENT` | `PROVIDER_CLEARING` | Settlement report |
| FX applied | from-asset clearing / to-asset clearing (two balanced legs, one per asset) + `FX_DIFFERENCE` | — | Quote applied |
| Refund approved | `TALENT_PAYABLE` or `PLATFORM_REVENUE` per policy | `REFUNDS_PAYABLE` | Finance approval |
| Refund completed | `REFUNDS_PAYABLE` | `PROVIDER_CLEARING` or `KINTOVO_SETTLEMENT` | Provider confirmation |
| Chargeback received | `CHARGEBACKS` | `PROVIDER_CLEARING` or `KINTOVO_SETTLEMENT` | Provider event |
| Overpayment or unmatched | `PROVIDER_CLEARING` | `SUSPENSE` | Reconciliation |
| Manual adjustment | as needed | `ADJUSTMENTS` | Two-person approval (§5) |

Every journal entry has:
- a unique `idempotencyKey`, derived from the business event, for example `collection-confirmed:<providerTxId>`;
- `type`;
- references to the obligation, payment intent and provider transaction;
- `createdBy`, a person or `system:<job>`.

Postings balance to zero **per asset**.

## 4. Transaction types (record model)

| Record | Purpose |
|---|---|
| `PaymentObligation` (extends `CompensationObligation`) | What is owed, by whom, to whom, in the contract asset |
| `PaymentIntent` | One attempt to collect or pay out: direction, asset, amount, provider, status, unique `idempotencyKey`; **at most one open collection intent per obligation** |
| `ProviderTransaction` | What the provider reported: its reference, our reference, amounts, assets, fees, status, raw payload hash, received-at, verified-at |
| `ProviderEvent` | Each webhook, deduplicated on `(provider, eventId)` or a payload hash |
| `FxQuote` | Conversion offered and applied |
| `JournalEntry` / `LedgerPosting` | Accounting effect |
| `ReconciliationRun` / `ReconciliationItem` | Each comparison and each exception, with resolution |
| `AuditLog` | Who did what (exists) |

## 5. Audit requirements

- **Append-only:** journal entries are never edited or deleted. Corrections are reversing entries.
- **Manual adjustments** need a reason, a supporting reference, the maker, and a **different approver** (`FINANCE` or `ADMIN`). Both are recorded in `AuditLog`.
- **Retention:** keep financial records for at least the period counsel confirms. The Money Laundering Act requires 5 years, per secondary summaries; the tax rules may be longer.
- **Raw provider payloads** are stored hashed. Full payloads go only where counsel and the data-protection assessment allow.
- **Daily ledger invariants:**
  - every entry balances per asset;
  - no `TALENT_PAYABLE` goes negative;
  - `PROVIDER_CLEARING` ages above 3 days are flagged.

## 6. Reconciliation

| Item | Source of truth | Kintovo side | Match key |
|---|---|---|---|
| Collections | Provider transaction list or settlement report (API or export) | `ProviderTransaction` + `PaymentIntent` | Kintovo reference (sent to the provider) and provider reference |
| Payouts and splits | Provider transfer or settlement records | Payout intents, `TALENT_PAID` | Same |
| Fees | Provider fee fields and statements | `PROVIDER_FEES` | Per transaction |
| Refunds and reversals | Provider refund records | Refund intents | Refund reference |
| FX | Provider-applied rate and amount | `FxQuote.applied` | Transaction |
| Kintovo settlement | Bank or provider settlement into Kintovo's account | `KINTOVO_SETTLEMENT` | Settlement batch |
| USDT | Provider records **and** the public chain (tx hash, amount, contract, confirmations) | Provider transaction | `txHash` |

**Daily job** (the outbox runner, which already projects the shadow ledger):
1. Pull the previous day's provider records where an API exists. Otherwise Finance uploads the provider's export (Paga documents portal exports).
2. Match by reference.
3. Classify each item as:
   - **matched**;
   - **amount mismatch**;
   - **missing internally** (provider has it, Kintovo doesn't: never auto-create a payout from it, only record it in `SUSPENSE`);
   - **missing at provider** (Kintovo thinks it happened, the provider doesn't);
   - **status mismatch**;
   - **FX variance beyond tolerance**.
4. Raise each exception on System health and the Finance queue (the existing alert mechanism).
5. Resolve with an adjustment or a status correction, with approval and reason.
6. Reconciliation run totals per asset must match before a day is marked closed.

**Never** treat a reconciliation exception as permission to re-send money. Recovery always goes through the provider's status API with the original reference, as the outbox handlers already do for Paga.
