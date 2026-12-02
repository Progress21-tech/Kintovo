# G. Technical payment architecture

Provider-independent and built inside the existing modular monolith (ADR-002): no new services. It reuses the outbox (ADR-004), the shadow ledger (ADR-007), `reportError` and the System health checks. Nothing here is implemented in Stage 4.

## 1. Architecture diagram

```mermaid
flowchart LR
  subgraph Product["Product domains (existing)"]
    MS[Milestones / agreements] --> OB[Obligations]
    CP[Campaigns] --> OB
  end
  OB --> PS[Payment service<br/>intents, rules, approvals]
  PS --> FEE[Fee and FX service<br/>quotes, rounding]
  PS --> REG[(Asset and capability registry)]
  PS --> OUT[(Outbox)]
  OUT --> AD{Provider adapters}
  AD --> PG[Paga]
  AD --> PY[Paystack]
  AD --> FW[Flutterwave]
  AD --> BU[Busha (disabled)]
  WH[Webhook endpoints<br/>verify, dedupe, store] --> VER[Verification service<br/>status query by reference]
  VER --> PS
  PS --> LED[(Double-entry ledger)]
  REC[Daily reconciliation job] --> AD
  REC --> LED
  REC --> EXC[Exceptions queue / System health]
  ADM[Finance console<br/>maker-checker] --> PS
  PS --> AUD[(Audit log)]
```

## 2. Module responsibilities

| Module (`src/server/payments/…`) | Responsibility |
|---|---|
| `registry` | Assets and provider capabilities (03 §2); the only place that answers "may provider P do direction D in asset X for Kintovo?" |
| `obligations` | Extends `CompensationObligation`: contract amount and asset, due rule, payee, payer |
| `intents` (collection and payout service) | Creates at most one open intent per obligation and direction; chooses the provider from the registry; enqueues provider calls in the outbox |
| `fees-fx` | Platform fee (business-paid %, snapshotted per agreement version; DR-001 §3), provider-fee estimates, quotes; integer rounding rules (03 §4) |
| `adapters/<provider>` | Translate to and from provider APIs; never contain business rules |
| `webhooks/<provider>` | Verify the signature or hash, check timestamp freshness, store `ProviderEvent`, enqueue verification. **No state change from the webhook body alone.** |
| `verification` | Calls the provider's status API by our reference; maps the result to the internal state; applies the state transition and the journal in one DB transaction |
| `ledger` | Exists (shadow); becomes authoritative per the Stage 5 plan |
| `reconciliation` | Daily matching (04 §6) |
| `controls` | Limits, approval workflow, suspicious-activity rules, kill switch per provider and asset |

## 3. Provider adapter interface

This extends the existing `PaymentProviderAdapter` in `src/server/payment-providers.ts`.

```ts
type Direction = "COLLECT" | "PAYOUT" | "REFUND" | "CONVERT";
type Capability = { direction: Direction; asset: string; countries: string[]; minMinor?: bigint; maxMinor?: bigint;
                    split?: boolean; conditionalRelease?: false; status: "DOCUMENTED" | "CONFIRMED_IN_WRITING" | "APPROVED_FOR_KINTOVO" | "UNSUPPORTED" };

interface PaymentProvider {
  readonly name: string;
  capabilities(): Capability[];                     // explicit; unsupported = absent or UNSUPPORTED
  createCollection(i: { reference: string; amountMinor: bigint; asset: string; payer: PayerRef;
                        splits?: SplitLine[]; returnUrl?: string }): Promise<ProviderResult<CollectionHandle>>;
  createPayout(i: { reference: string; amountMinor: bigint; asset: string; destination: VerifiedDestination }): Promise<ProviderResult<PayoutHandle>>;
  refund(i: { reference: string; originalReference: string; amountMinor: bigint; asset: string }): Promise<ProviderResult<RefundHandle>>;
  quote?(i: { from: string; to: string; amountMinor: bigint; side: "SOURCE" | "TARGET" }): Promise<ProviderResult<Quote>>;
  status(reference: string, kind: "COLLECTION" | "PAYOUT" | "REFUND"): Promise<ProviderResult<NormalisedStatus>>;
  verifyWebhook(raw: string, headers: Headers): WebhookCheck;   // signature, freshness; no parsing trust
  parseWebhook(raw: string): NormalisedEvent;                    // only after verifyWebhook passes
  listTransactions?(from: Date, to: Date): AsyncIterable<NormalisedTransaction>; // reconciliation
}

type ProviderResult<T> = { ok: true; value: T; raw: unknown } | { ok: false; error: ProviderError; raw: unknown };
type ProviderError = { kind: "UNSUPPORTED" | "NOT_APPROVED" | "VALIDATION" | "INSUFFICIENT_FUNDS" | "DUPLICATE_REFERENCE"
                             | "RATE_LIMITED" | "TEMPORARY" | "UNKNOWN_OUTCOME"; providerCode?: string; message: string };
type NormalisedStatus = "PENDING" | "SUCCEEDED" | "FAILED" | "REVERSED" | "REFUNDED" | "PARTIALLY_REFUNDED" | "UNKNOWN";
```

- Calling an operation the adapter doesn't support for Kintovo returns `UNSUPPORTED` or `NOT_APPROVED` (today's `ProviderNotApprovedError`). It never pretends.
- **`UNKNOWN_OUTCOME`** (a timeout after sending) is a first-class result. The intent stays `PENDING_VERIFICATION`, and only a status query by the same reference may settle it. This is the rule the existing Paga payout code follows.
- Provider-specific status codes are mapped in one table per adapter, with "unknown code → `UNKNOWN`", never success.

## 4. Transaction lifecycle (collection)

> The obligation's **payment status** is defined in DR-001 §4. It is independent of milestone status, and includes `ON_HOLD_DISPUTE` and split settlement states. The diagram below is the payment-intent level.

```mermaid
stateDiagram-v2
  [*] --> DUE: obligation payable
  DUE --> INITIATED: intent created (unique key)
  INITIATED --> PENDING_VERIFICATION: provider accepted / timeout
  PENDING_VERIFICATION --> CONFIRMED: status API says success (amount, asset, reference match)
  PENDING_VERIFICATION --> FAILED: provider says failed
  FAILED --> INITIATED: new attempt (new intent, same obligation)
  CONFIRMED --> SETTLED: provider settlement / split confirmed
  CONFIRMED --> REFUND_PENDING: approved refund
  REFUND_PENDING --> REFUNDED
  SETTLED --> CHARGEBACK: provider chargeback event
  CONFIRMED --> EXCEPTION: amount/asset mismatch
```

The payout lifecycle mirrors it: `PAYABLE → APPROVED (maker-checker above threshold) → INITIATED → PENDING_VERIFICATION → PAID | FAILED | REVERSED`.

## 5. Webhooks and idempotency

1. **Raw body first:**
   - verify the signature or hash with the provider's scheme (Paga SHA-512 field hash; Paystack HMAC, to be confirmed from docs; Busha `x-bu-signature` HMAC-SHA256);
   - Flutterwave's `verif-hash` is only a shared secret, so treat it as weak and always re-verify by API;
   - reject anything stale where a timestamp exists;
   - compare in constant time (existing helpers do).
2. **Store** a `ProviderEvent` with a unique `(provider, eventId or payloadHash)`. Duplicates return 200 with no effect.
3. **Enqueue** verification in the outbox and respond 200 quickly (Paga requires under 5 seconds).
4. **Verification** queries the provider by **our** reference, then checks that amount, asset and currency, and payee match the intent. Only then does a transition happen, together with its journal entry, in one transaction, guarded by `updateMany where status = expected` (the existing claim pattern).

**Idempotency keys:**
- intent: `collect:<obligationId>:<attempt>`;
- provider reference = intent id;
- journal: `<event>:<providerTxId>`;
- payout: `payout:<payableId>` (the provider rejects a duplicate reference: Paga documents this).
- For providers without documented idempotency (Busha), Kintovo must query status before any retry.

**A frontend redirect or "success" page never changes state.** It shows "Payment being confirmed" until verification completes.

## 6. Security controls

| Control | Design |
|---|---|
| Credentials | Server-side env only (Vercel Production), per provider and environment; never `NEXT_PUBLIC_*`; rotate on staff change; Live keys stored only after approval |
| Live switch | Live is refused in code unless `PAYMENTS_LIVE_<PROVIDER>=true` **and** the registry row is `APPROVED_FOR_KINTOVO`: two independent gates (Paga already refuses Live in code) |
| Payout authorisation | Payouts only to destinations verified with the provider (name enquiry) and owned by the payee; new or changed destinations get a cooling-off delay (exists for withdrawals); maker-checker above a threshold; Finance role required |
| Limits | Per transaction, per payee per day, per business per day, per asset; configurable in `PlatformSetting`; breaches go to review, not silent failure |
| Replay protection | Event dedupe, timestamp checks, single open intent, state-guarded transitions |
| Duplicate payments | Unique intent per obligation; a second confirmed payment becomes an overpayment exception and a refund |
| Suspicious activity | Rules from 06 §4 create review items; payouts on hold until cleared; an STR path per counsel |
| Audit | Every intent, approval, adjustment and config change is written to `AuditLog`; errors go to Sentry via `reportError` |
| Kill switch | Per provider and per asset in `PlatformSetting`; disables new intents, while verification and reconciliation keep running |

**USDT verification** (only when approved):
- accept a deposit only when the approved provider reports it confirmed **and** an independent check of `txHash` on the declared network shows:
  - the right token contract;
  - the receiving address the provider issued;
  - the amount;
  - at least the provider's required confirmations;
- wrong network or wrong token → exception (funds may be unrecoverable: the UI must show the network prominently and accept one network per payment request).

## 7. Milestone payments: six separate states

| # | Event | Recorded as | Authorises |
|---|---|---|---|
| 1 | Milestone approved in Kintovo | `Milestone.status = APPROVED` | Only that work was accepted |
| 2 | Payment obligation becomes due | `PaymentObligation.status = DUE` | Asking the business to pay |
| 3 | Provider confirms receipt | `PaymentIntent = CONFIRMED` (verified) | Recognising the payable and commission |
| 4 | Provider permits conditional release | **No candidate documents this.** Under Model A it isn't needed: settlement follows confirmation. Under Model B it is the licensed holder's release instruction. | Release only if the holder confirms |
| 5 | Payout initiated | Split flows: no Kintovo-initiated payout; status `SETTLEMENT_PENDING` until the provider reports settlement. Transfer rails only: `PAYOUT_INITIATED`. (DR-001 §4) | — |
| 6 | Payout completed | `Payout = PAID` (verified) | Talent paid |

Approval (1) never triggers (5) directly. Under Model A, the path is 1 → 2 → business pays → 3 → the provider settles the split → 6.

**Alternative where conditional release is unavailable** (the current finding for every candidate): Model A, paying per milestone after approval. Its limitation is that talent carries non-payment risk; mitigations are in 02 §5. Prefunding requires a licensed holder (Model B) and counsel's sign-off.
