# C. Currency and digital asset architecture

## 1. Principles

1. **An asset is a unit that can't be swapped for another without a recorded conversion.** NGN, USD, EUR and GBP are fiat assets. USDT is not one asset: **each network is a separate asset** (USDT on Tron and USDT on Ethereum are different tokens, contracts and rails).
2. **USD ≠ USDT.** No code path may treat them as equal, even at a 1:1 rate. Converting between them is a conversion with a quote, rate, provider and fee.
3. **Integer minor units only.** Amounts are stored as `BigInt` in the asset's smallest unit. Rates are decimal strings with fixed scale. No floating point anywhere money is calculated.
4. **No silent substitution.** A payment in an asset other than the one requested is recorded as received in that asset, then converted explicitly or refunded.
5. **Adding an asset is data, not a redesign.** A new asset is a registry row, plus provider capability rows.

## 2. Asset registry (extends the existing `LedgerAsset`)

| Field | Meaning |
|---|---|
| `code` | Kintovo's unique code: `NGN`, `USD`, `EUR`, `GBP`, `USDT-TRON`, `USDT-ETHEREUM`, … |
| `kind` | `FIAT` or `DIGITAL_ASSET` |
| `isoCode` / `symbol` | `USD` for fiat; `USDT` symbol for tokens (display only, never used to match) |
| `decimals` | Minor-unit exponent used in Kintovo's ledger |
| `network` | Null for fiat; for tokens, the network (`TRON`, `ETHEREUM`, `BSC`, `SOLANA`, `PLASMA` …) |
| `contractAddress` / `assetIdentifier` | Token contract or mint address, **copied from the issuer's and approved provider's official sources and checked on-chain**, never typed from memory |
| `onChainDecimals` | The token's own decimals on that network. It may differ by network: verify on the contract. |
| `requiredConfirmations` | From the approved provider's written policy for that network |
| `enabled` | Off until regulatory, provider and founder approvals exist. Today only NGN is in any live candidate flow; **all USDT assets are disabled** (the existing code already refuses USDT until a network is approved). |

**Fiat precision:** NGN, USD, EUR and GBP each use 2 decimal places (kobo, cents, cents, pence).

**USDT precision:** the ledger keeps the token's on-chain precision per network, so received amounts are exact. Kintovo must not assume one value for all networks.

### Provider capability rows (separate table)

`(provider, assetCode, direction ∈ {COLLECT, PAYOUT, SETTLE, CONVERT}, countries, min, max, feeModel, settlementTime, status ∈ {DOCUMENTED, CONFIRMED_IN_WRITING, APPROVED_FOR_KINTOVO, UNSUPPORTED}, evidenceUrl, checkedAt)`.

This is where the per-asset collection, payout, settlement and conversion availability from the brief lives. It's kept as data so the code refuses anything not `APPROVED_FOR_KINTOVO`. Current evidence is in 05.

## 3. Amount roles: kept distinct on every transaction

| Role | Example field | Description |
|---|---|---|
| Contractual | `contractAmountMinor`, `contractAsset` | What the agreement or milestone says (today `Int` whole units plus a free-text currency; migrate per §6) |
| Requested collection | `requestedAmountMinor`, `collectionAsset` | What the payer was asked to pay, in what asset |
| Received | `receivedAmountMinor`, `receivedAsset` | What the provider says arrived |
| Settled | `settledAmountMinor`, `settlementAsset` | What reached the recipient's or Kintovo's account after provider conversion and fees |
| Payout | `payoutAmountMinor`, `payoutAsset` | What was sent to the talent |
| Fees | separate fee lines: `provider`, `asset`, `amountMinor`, `type` (collection, payout, FX, network) | Never netted silently |
| Conversion | `FxQuote`: `fromAsset`, `toAsset`, `rate` (decimal string), `rateScale`, `source`/provider, `quotedAt`, `expiresAt`, `appliedAt`, `providerReference` | One per conversion actually applied |

For USDT, the provider transaction additionally records:
- `network` and `contractAddress` (from the asset);
- `txHash`;
- `fromAddress` and `toAddress`;
- `confirmations` and `requiredConfirmations`;
- `confirmedAt`;
- `networkFeeAmount` and `networkFeeAsset` (often the network's native token, a third asset);
- `amountSent` and `amountReceived`;
- `providerReference`;
- for networks that need one, `memo` or tag.

## 4. Rounding rules

- **Conversion:** `toMinor = floor(fromMinor × rate × 10^(toDecimals − fromDecimals))`, computed with integer or decimal arithmetic. Use **round half up** only where a provider documents that it does. Otherwise **use the provider's reported settled amount as the truth** and book the difference.
- **Percentages (commission, bonus):** `floor(amount × bps / 10000)` (the existing `calculatePaymentFeeBreakdown` and `calculateCreatorBonus` rule). The remainder stays with the payer, never vanishes.
- **Splits:** allocate the floor to each party, and give the leftover minor units to a named party (proposal: the talent), so totals always balance.
- **Display** is formatting only; it never feeds back into calculations.

## 5. Worked examples (illustrative rates, not quotes)

### Example 1: USD project, collected in NGN, talent paid in NGN

This is what Paga's cross-border product does: the payer sends USD by ACH, wire or SWIFT, and the business account receives **NGN at the rate on arrival**.
- Milestone (contract): **USD 1,000.00**, stored as `contract = 100000 USD-cents`.
- Collection request: NGN settlement, with an indicative quote of 1,500.0000 NGN per USD, valid for N minutes.
- On arrival, the provider applies 1,480.0000 and charges a fee of USD 25.00. It reports a settled amount of NGN 1,443,000.00 (`144300000 kobo`).
- Ledger:
  - receivable USD 1,000.00 cleared, recorded in USD;
  - FX conversion journal USD → NGN at 1,480;
  - provider fee line USD 25.00 (or its NGN equivalent, as the provider reports it);
  - **FX difference** against the indicative rate: NGN 20,000.00 per USD 1,000 at the 20-naira rate gap, booked to `FX_DIFFERENCE`.
- Talent payable: the agreed USD 1,000.00 is the professional's amount, never reduced by Kintovo's fee (DR-001). Kintovo's platform fee is charged to the business on top (for example, at a *hypothetical* 10%, USD 100.00 more). How the FX gap and the conversion fee are handled is register item 9 (11). The recommendation is that the business bears them as separate disclosed lines.

### Example 2: USD project, collected in USDT, talent paid in NGN

Only possible after USDT approvals (06).
- Contract USD 1,000.00. The business pays **USDT on one approved network**, for example 1,000.000000 USDT-TRON at a quoted USDT/USD rate of 1.0000. **Even at par this is a conversion**, recorded with a quote.
- Network fee in TRX is paid by the payer's wallet; Kintovo records it only if it bears it.
- The provider confirms after its required confirmations and credits USDT-TRON.
- Payout:
  - the provider converts USDT → NGN (quote 1,478 NGN per USDT, fee NGN 200);
  - the talent receives the NGN equivalent of the agreed amount. Kintovo's fee is charged to the business on top and is not deducted from this amount (DR-001).
- Journals: USDT receivable → USDT clearing → conversion → NGN payable → payout. Each step carries its own quote and fee.

### Example 3: NGN contract, talent wants USD

Not available with today's candidates: no documented USD payout to Nigerian bank accounts for third parties. The registry refuses it until a provider row is `APPROVED_FOR_KINTOVO`.

## 6. Exchange-rate risk: who bears it

| Model | Talent receives | Risk on |
|---|---|---|
| **Contract currency is the payout promise** | The contract amount, in the contract currency or its equivalent at the payout-day rate | Business (pays enough to cover) or Kintovo (if Kintovo guarantees). Needs pricing headroom. |
| **Pass-through** (recommended to start) | Whatever the collected amount converts to, minus disclosed fees | Talent. Simple; must be disclosed clearly before agreement. |
| **Locked quote at payment** | Converted at the quote locked when the business pays; the provider honours it for its validity window | Provider honours the window; outside it, pass-through |

Whatever is chosen must be shown in the agreement **before** acceptance, and stored on the agreement version as `fxPolicy`.

## 7. Migrating today's amounts (Stage 5, expand/contract)

Today, `Proposal`, `AgreementVersion`, `Milestone`, `CompensationObligation`, `WithdrawalRequest`, `Campaign*` and `RateCeiling` use `Int` whole units with a free-text currency.
1. **Expand:** add `amountMinor BigInt` and `assetCode` (FK to the registry) next to each.
2. Backfill `amountMinor = amount × 10^decimals`.
3. Write both.
4. Read the new fields.
5. Contract later, with the destructive-migration approval line.

The migration gate added in Stage 3 enforces this order.
