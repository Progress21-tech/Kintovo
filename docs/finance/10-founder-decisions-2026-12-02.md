# DR-001: Founder decisions on the payment model (2 December 2026)

> **Note added 3 December 2026 (not an amendment):** a revised model has been proposed (third-party milestone escrow, funded before work) in `14`–`19`, with an unsigned decision package `18-founder-decision-brief-dr002-proposed-2026-12-03.md`. If signed, DR-002 decisions 1 and 2 would amend decision A's payment trigger; decisions B and C would be unchanged. This record stays as approved. Nothing here changes unless the founder signs DR-002.

> **Update, 3 December 2026:** the founder approved DR-002 (`20-dr002-founder-decisions-2026-12-03.md`), explicitly in conversation. **Decision A's payment trigger is amended by DR-002** (fund before work into third-party escrow; release on approval; pay-after-approval retained as the fallback). Decisions B and C are unchanged. This record is otherwise left exactly as approved on 2 December.

**Status:** approved by the founder as the **provisional business model**.
- This is **not** a legal opinion and **not** provider approval.
- No code, provider setting or production configuration changes with this record.

## 1. Decisions

| # | Decision | Exact scope |
|---|---|---|
| A | **Pay per approved milestone** | The business and the professional agree scope, milestones, deliverables and compensation. The professional submits; the business approves. Kintovo then **starts** the payment process. The provider collects and distributes according to its approved capabilities and arrangement, and Kintovo records and reconciles. Approval ≠ payment succeeded; approval ≠ escrow; Kintovo never presents funds as secured or held. |
| B | **The business pays Kintovo's platform fee** | Charged **on top of** the professional's agreed compensation. The professional's agreed amount is never reduced by Kintovo's fee. |
| C | **Fee = a percentage of each milestone** | Configurable, never hard-coded. **The percentage is not decided.** Every rate in these documents is hypothetical. Provider charges are recorded separately from Kintovo's revenue. |

Decision A selects Model A in `02-financial-model.md` §5 and rules out Models B and C as the starting point. Decisions B and C settle part of decision 2 in 02 §6 (who pays, and the basis), but not the rate.

## 2. Inconsistencies found in the earlier Stage 4 documents (and fixed in place)

| Where | Earlier text | Conflict | Fix |
|---|---|---|---|
| 02 §4C, §6 item 2 | "who pays it (business on top, or deducted from talent)" | Decided: business, on top | Marked decided; rate still open |
| 03 §5 examples 1 and 2 | Talent paid "… minus commission" | Contradicts decision B | Examples rewritten: commission added to the business's charge |
| 04 §3 | "`TALENT_PAYABLE` net + `PLATFORM_REVENUE`" on one gross receivable | Implied the fee came out of the talent's amount | Receivable = milestone + fee; payable = full milestone amount |
| 07 §4 and §7 | Single collection state machine; "payout initiated" for every flow | Split settlement has no Kintovo-initiated payout; dispute after approval not represented | Independent payment-status model added (§4 below); 07 updated |
| Code (not changed): `src/server/payment-fees.ts` | `feePayer` default deducts the provider fee from the recipient, and `RECIPIENT` also deducts the platform fee | Contradicts decision B and keeps provider fees hidden in the recipient amount | Recorded as Stage 5 work; the function isn't called anywhere today |
| Code (not changed): milestone approval (`delivery-actions.ts:192`) | Approval creates the obligation **and** queues a Paga sub-account transfer (wallet model) | Decision A: approval creates an obligation; money moves only after a verified collection | Stage 5 work; Sandbox only today |
| Code (not changed): disputes (`delivery-actions.ts:295`) | A dispute on an **approved** milestone is recorded, but nothing changes the milestone or its obligation | No way to pause payment of an approved but disputed milestone | Payment status `ON_HOLD_DISPUTE` (§4) |
| Schema (not changed): `AgreementVersion` | No fee field | Fee can't be snapshotted at agreement | Stage 5 expand migration (§3) |

**Still valid without new evidence:**
- the asset registry (03 §1–2);
- USD ≠ USDT;
- integer minor units;
- the double-entry ledger structure (04 §1–2, §5–6);
- the provider comparison facts (05);
- the regulatory findings (06);
- the adapter interface and webhook design (07 §3, §5–6).

**Needs new evidence:** whether each provider can charge *milestone + fee* and settle *exactly the milestone amount* to the professional (§5).

## 3. Platform fee: calculation specification

| Rule | Specification |
|---|---|
| Basis | The milestone's agreed amount (`contractAmountMinor`, contract asset). The fee is a separate line, in the **same asset**. |
| Formula | `feeMinor = round(milestoneMinor × feeBps / 10000)`. Rounding mode is a founder or finance choice (register item 3 in 11). The proposal is round half up, so the business is never charged a fraction it can't see. Integer arithmetic only. |
| Rate storage | The `PlatformSetting` key `platform_fee` holds `{ bps, minMinor?, maxMinor?, effectiveFrom }`. Every change is written to `AuditLog` (maker, approver, old and new value). |
| Snapshot | The rate in force is copied to the **agreement version when both parties accept it** (`platformFeeBps`, plus any min or max), and from there onto each milestone obligation. A later rate change **never** alters an accepted agreement. *Alternative:* snapshot at milestone creation. Founder choice; register item 1a. |
| Changes to a milestone | Only through a change request, which creates a new agreement version accepted by both parties. That version gets its own snapshot of the rate in force at its acceptance, shown to the business before acceptance. Founder choice: keep the original rate for amended agreements (register item 1b). |
| Partial settlement | Fee = rate × **settled** amount (the accepted partial amount), using the snapshotted rate |
| Business charge | `milestone + platformFee (+ providerFee if the business bears it) (+ VAT on the fee, per tax advice)`, each a separate line on the invoice or checkout |
| Refunds | Professional's share and Kintovo's fee are refunded under separate rules (register item 7) |
| Provider fees | Recorded as `PROVIDER_FEES` expense lines from the provider's reported amounts; **never** netted into `PLATFORM_REVENUE` |
| Audit | Each obligation stores `feeBps`, `feeMinor`, the formula version and `snapshotSource` (agreement version id), so any fee can be recomputed and explained later |

**Hypothetical illustration only (the rate isn't decided):** milestone NGN 200,000.00 at a *hypothetical* 10%.
- The business is charged NGN 200,000.00 + NGN 20,000.00 platform fee = NGN 220,000.00, plus any provider fee the business bears.
- The professional's share is NGN 200,000.00.
- The provider's fees are recorded separately. If the business bears them, they are added to the charge. If Kintovo bears them, they reduce Kintovo's net revenue, **never** the professional's share.

## 4. Payment status, independent of milestone status

Milestone status (`NOT_STARTED … APPROVED, DISPUTED`) stays as it is. A new **payment status** lives on the obligation.

| Payment status | Meaning | Justified by |
|---|---|---|
| `DUE` | Approved; the obligation exists; the business has been asked to pay | Decision A |
| `PAYMENT_INITIATED` | The business started checkout or a transfer; the intent exists | 07 §4 |
| `PAYMENT_FAILED` | The provider reported failure or the attempt expired; the obligation stays due | 07 §4 |
| `COLLECTED` | Provider receipt **verified** by status query (not by redirect) | 07 §5 |
| `SETTLEMENT_PENDING` | Collected; the provider hasn't yet reported settlement of the professional's share | Split docs: settlement "based on your settlement cycle" |
| `PAID_TO_PROFESSIONAL` | The provider reports the professional's share settled (split), or a Kintovo-initiated transfer was verified (non-split rail) | Provider reports |
| `PAYOUT_INITIATED` / `PAYOUT_FAILED` | **Only** for rails where Kintovo initiates a transfer (for example a partial settlement paid by transfer) | Paga and Paystack transfer docs |
| `ON_HOLD_DISPUTE` | A dispute was opened on an approved milestone **before collection**. No payment request is sent until it's resolved. | Code gap above; no provider hold needed because nothing was collected |
| `REFUND_INITIATED` / `REFUNDED` / `PARTIALLY_REFUNDED` | The provider refund was requested or completed | Provider refund docs |
| `CHARGED_BACK` | The provider reported a chargeback | Flutterwave MSA §7 |
| `CANCELLED` | The obligation was withdrawn before collection (dispute resolved at zero) | Dispute resolution |

**No conditional-release state exists.** No provider has confirmed holding funds and releasing them on instruction.
- A dispute raised **after** collection can't stop a split that the provider settles automatically. It's handled as a refund or recovery case, not a hold.
- **Whether a split can be delayed is a provider question** (§5).

## 5. Implications for providers and law

New questions for each provider, added to 08:
1. Can one charge be *milestone + platform fee*, with the professional's sub-account receiving **exactly** the milestone amount (flat split) and Kintovo receiving the remainder?
2. Who bears your processing fees and stamp duty on a split? Can the main account (Kintovo) bear all of them, so the professional's share isn't reduced?
3. What happens if fees exceed Kintovo's share? Flutterwave documents that if a flat split exceeds the post-duty settlement, **"the whole settlement goes to the main account"**. That would leave the professional's money with Kintovo, which decision A must avoid. Kintovo must configure fees so that can't happen, and needs your written behaviour for it.
4. How are refunds and chargebacks on a split debited, between the sub-account and the main account?
5. Can split settlement be delayed or paused per transaction (for a dispute raised after collection)? If not, confirm.

New questions for counsel, added to 06 §3:
- Under decision A, is Kintovo the professional's commercial agent, a marketplace facilitator, or a principal?
- Is VAT due on the platform fee, including for foreign businesses?
- Must the fee and the professional's compensation be invoiced separately, and by whom?
- Does settling the professional's share by split still count as "collection on behalf"?
