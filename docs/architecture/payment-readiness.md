# Payment-ready architecture

No payment integration is implemented or changed by this document. Live payments remain disabled.

> Superseded in detail by the Stage 4 package in `docs/finance/` (2 December 2026): fund-flow models, asset registry, ledger, provider comparison and regulatory assessment.

## 1. What exists

- `payment-providers.ts`: a provider interface with operations (`collect`, `transactionStatus`, `payout`, `payoutStatus`, `refund`), a status (`SIMULATED`, `SANDBOX`, `EVALUATION_ONLY` or `DISABLED`) and `ProviderNotApprovedError`. It states explicitly that Kintovo does not hold funds and that no adapter is escrow.
- **Paga (Sandbox):**
  - virtual accounts for users and organisations (`PagaAccount`);
  - an account ledger in minor units (`PagaAccountLedgerEntry`, `BigInt amountMinor`, idempotent on provider transaction and event IDs, with FX source fields);
  - USD collections (`PagaUsdCollection`);
  - NGN bank payouts with a charge-then-transfer flow and reimbursement after a reversal (`PagaPayout`);
  - compensation transfers between Kintovo-held accounts (`PagaCompensationTransfer`).
- **Obligations:** `CompensationObligation` (amount `Int`, major units, a currency string) plus `LedgerEntry` (kinds such as `PARTIAL_SETTLEMENT`, `SIMULATED_SETTLEMENT` and `ADJUSTMENT`).
- **Webhooks:** Paga hash verification; generic HMAC with `PaymentWebhookEvent` deduplication.

## 2. Gaps for multi-currency and stablecoins

1. **Units.** Obligations use whole major units in `Int`. That cannot represent kobo or cents, caps amounts at about 2.1 billion, and has no room for 6-decimal stablecoins. Paga records already use `BigInt` minor units.
2. **Currency versus asset.** `currency` is free text. USD (fiat, ISO 4217, 2 decimals) and USDT (a token on a specific network, 6 decimals, a contract address) must be different units. They are never interchangeable without a recorded conversion.
3. **No provider-neutral ledger.** Balances are derived from Paga's ledger or from obligations. A second provider would need its own path.
4. **No quote or FX record** separate from a provider's transaction.
5. **No scheduled reconciliation.**

## 3. Target model (additive; does not replace the Paga tables)

```mermaid
erDiagram
  Asset ||--o{ LedgerPosting : "denominates"
  LedgerAccount ||--o{ LedgerPosting : "has"
  JournalEntry ||--|{ LedgerPosting : "balances"
  PaymentIntent ||--o{ ProviderTransaction : "executed by"
  PaymentIntent }o--|| CompensationObligation : "settles"
  ProviderTransaction ||--o{ JournalEntry : "recorded as"
  FxQuote ||--o{ JournalEntry : "applies to"
  ProviderTransaction ||--o{ ProviderWebhookEvent : "updated by"
```

| Entity | Purpose | Key fields |
|---|---|---|
| `Asset` | Unit of account | `code` (`NGN`, `USD`, `USDT`), `kind` (`FIAT` or `DIGITAL_ASSET`), `decimals` (2 or 6), `network` (for example `TRON` or `ETHEREUM`; null for fiat), `contractAddress` |
| `LedgerAccount` | Whose balance | owner (user, organisation or platform), purpose (`RECEIVABLE`, `PAYABLE_TO_TALENT`, `PLATFORM_FEES`, `PROVIDER_CLEARING:<provider>`), `assetId` |
| `JournalEntry` | One business event | `type`, `idempotencyKey` (unique), `reference` to the obligation, intent or transaction, `createdBy` |
| `LedgerPosting` | Debit or credit | `journalEntryId`, `accountId`, `amountMinor BigInt` (signed), `assetId`. Postings in one entry sum to zero **per asset**. |
| `PaymentIntent` | What Kintovo wants to happen | direction (`COLLECTION` or `PAYOUT`), amount and asset, counterparty, status, provider chosen, `idempotencyKey` |
| `ProviderTransaction` | What the provider did | provider, provider reference, amount and asset as reported, fees, status, raw payload hash |
| `FxQuote` | A conversion that was offered or used | from/to asset, rate (decimal string), source, `expiresAt`, provider reference |

Rules:

- Provider records (today's Paga tables, future USDT provider tables) stay **separate** from the ledger. A provider event creates a `ProviderTransaction`, and a handler then posts a balanced `JournalEntry`. Reconciliation compares the two.
- Fees, FX differences and reversals are separate postings. They are never netted silently.
- USD balances and USDT balances live in different accounts. Converting between them is a journal entry with an `FxQuote`, even at a rate of 1.0.
- Obligations migrate to `amountMinor BigInt` with an `assetId`, using expand/contract steps. Existing rows are converted by multiplying by 10^decimals.
- Every intent, transaction and journal entry has a unique idempotency key, so retries cannot double-post.

Adapter interface additions: `quote()`, `supportedAssets()`, `parseWebhook()` (verify and normalise), and `capabilities` per asset and network.

## Implementation status (2 December 2026): shadow mode

**Built:**
- `LedgerAsset` (USD and USDT kept separate; USDT refused until a network is approved), `LedgerAccount`, `JournalEntry` (one per idempotency key) and `LedgerPosting` (signed minor units).
- `src/server/ledger.ts`: every entry must balance per asset.
- `src/server/ledger-projector.ts`: projects existing records (obligations, confirmed Paga transfers, Paga wallet movements) into the ledger, idempotently, daily and on each System health view. It reconciles payable balances against open obligations and wallet balances against Paga's last reported balance.
- System health shows a "Payment ledger (shadow)" check.

**Deliberately not done yet:**
- Making the ledger authoritative.
- Changing `CompensationObligation.amount` to `BigInt` minor units.
- `PaymentIntent`, `ProviderTransaction` and `FxQuote`.

These follow once reconciliation has been clean for a sustained period and a second provider or USDT is approved. No payment flow reads or writes the ledger today.

## 4. What needs approval before any live money moves

| Dependency | Why |
|---|---|
| Paga Live approval and agreement | Live is disabled in code; no end-to-end Sandbox transaction has been demonstrated |
| Legal opinion on the marketplace flow in Nigeria | Kintovo holds balances in provider accounts. Whether this is payment facilitation, collection on behalf of others, or escrow-like activity affects licensing under CBN rules. A payment gateway is not an escrow provider. |
| Stablecoin provider selection and licence | USDT collection and payout need a licensed virtual asset service provider. In Nigeria that means SEC registration under the Investments and Securities Act 2025 and the SEC digital-asset rules, plus CBN guidance for banks. Kintovo must not take custody itself. |
| Network choice | TRON, Ethereum, Solana and others differ in fees and in provider support |
| Tax and FX treatment | VAT on fees, withholding, FX documentation for USD collections |
| Fee policy | `PLATFORM_FEE_BPS` is 0 pending approval |

Live cryptocurrency custody, transfers and collection are explicitly out of scope until these are in place.
