# ADR-007: Payment adapters and ledger

**Status:** Proposed. No payment integration changes are made by this ADR.

- **Current situation.**
  - A provider-neutral adapter interface; Paga Sandbox.
  - Paga ledgers in `BigInt` minor units.
  - Obligations in `Int` major units with free-text currency.
- **Problem.**
  - Multi-currency, USDT and a second provider need consistent units, separate assets and a ledger that is independent of any provider.
- **Options considered.**
  - Extend the obligation and Paga tables.
  - Add a double-entry ledger with asset-aware postings.
  - Use an external ledger service.
- **Evidence.** `payment-readiness.md` §1–2.
- **Recommendation.**
  - Additive tables: `Asset`, `LedgerAccount`, `JournalEntry`, `LedgerPosting`, `PaymentIntent`, `ProviderTransaction`, `FxQuote`.
  - Signed `BigInt` minor units.
  - Balanced per asset.
  - Idempotency keys throughout.
  - Introduce in shadow mode before it becomes authoritative.
- **Reason.**
  - USD and USDT are separate units.
  - Fees, FX and reversals become explicit.
  - Reconciliation compares provider records with the ledger.
- **Trade-offs.**
  - More tables and posting code.
  - Running both models in parallel until reconciliation matches.
- **Cost.** Development time only.
- **Security.** Finance-only access. Journal entries are append-only; corrections are new entries.
- **Migration.** Shadow postings, then daily reconciliation, then switching reads, then converting obligation amounts (expand/contract).
- **Reversal.** Shadow mode can be turned off without affecting the existing records.
- **Dependencies.** Paga Live approval; legal opinion on the marketplace flow; a licensed stablecoin provider. No custody by Kintovo.
