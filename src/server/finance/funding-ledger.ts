import type { JournalInput, LedgerOwner, PostingLine } from "@/server/ledger";
import { prorateHalfUp } from "@/server/finance/money";

/**
 * Ledger effects of milestone funding (Stage 5A). Pure builders; the funding service posts them
 * in the same transaction as the state change, each under a stable idempotency key.
 *
 * Accounts:
 * - FUNDING:<id> ESCROW_HELD / ESCROW_HELD_CONTRA: a memorandum pair recording money that the
 *   third-party escrow provider holds. They always net to zero together, so escrowed money is
 *   never a Kintovo asset or a spendable balance.
 * - PLATFORM COMMISSION_PENDING / COMMISSION_DEFERRED: Kintovo's fee while the money is held.
 *   Not revenue: it becomes revenue only on release (DR-002 decision 15), and is reversed if the
 *   money is refunded.
 * - PLATFORM PROVIDER_RECEIVABLE: fee (and VAT) the provider owes Kintovo after a release.
 * - PLATFORM PLATFORM_REVENUE, VAT_PAYABLE, PROVIDER_FEES, CHARGEBACKS, SUSPENSE.
 */
export const PLATFORM: LedgerOwner = { type: "PLATFORM", id: "kintovo" };

export type FundingFacts = { id: string; assetCode: string; milestoneAmountMinor: bigint; platformFeeMinor: bigint; vatMinor: bigint; businessChargesMinor?: bigint };

const fundingOwner = (id: string): LedgerOwner => ({ type: "FUNDING", id });

function entry(f: FundingFacts, type: string, key: string, occurredAt: Date, lines: Omit<PostingLine, "asset">[], metadata?: Record<string, unknown>): JournalInput | null {
  const nonZero = lines.filter((line) => line.amountMinor !== BigInt(0)).map((line) => ({ ...line, asset: f.assetCode }));
  if (nonZero.length < 2) return null;
  return { type, key, sourceType: "MilestoneFunding", sourceId: f.id, occurredAt, lines: nonZero, metadata };
}

const held = (f: FundingFacts) => f.milestoneAmountMinor + f.platformFeeMinor + f.vatMinor;

/** The provider confirmed the funds are secured. */
export function fundedEntries(f: FundingFacts, at: Date): JournalInput[] {
  return [
    entry(f, "ESCROW_FUNDED", `funding:${f.id}:funded`, at, [
      { owner: fundingOwner(f.id), purpose: "ESCROW_HELD", amountMinor: held(f) },
      { owner: fundingOwner(f.id), purpose: "ESCROW_HELD_CONTRA", amountMinor: -held(f) },
    ]),
    entry(f, "FEE_DEFERRED", `funding:${f.id}:fee-deferred`, at, [
      { owner: PLATFORM, purpose: "COMMISSION_PENDING", amountMinor: f.platformFeeMinor },
      { owner: PLATFORM, purpose: "COMMISSION_DEFERRED", amountMinor: -f.platformFeeMinor },
    ]),
  ].filter((e): e is JournalInput => e !== null);
}

/** Splits the fee and VAT in proportion to the part of the milestone released (half up). */
export function feeShare(f: FundingFacts, releasedMinor: bigint) {
  const fee = prorateHalfUp(f.platformFeeMinor, releasedMinor, f.milestoneAmountMinor);
  const vat = prorateHalfUp(f.vatMinor, releasedMinor, f.milestoneAmountMinor);
  return { fee, vat, feeReversed: f.platformFeeMinor - fee, vatReversed: f.vatMinor - vat };
}

/**
 * Settlement: `releasedMinor` of the milestone went to the professional and the rest was
 * refunded to the business. Covers full release (released = milestone), full refund
 * (released = 0) and a split. The fee is recognised pro rata and the rest reversed.
 */
export function settlementEntries(f: FundingFacts, releasedMinor: bigint, at: Date, label: "released" | "refunded" | "split"): JournalInput[] {
  const share = feeShare(f, releasedMinor);
  const refundedMinor = f.milestoneAmountMinor - releasedMinor;
  const memo = held(f);
  return [
    entry(f, "ESCROW_SETTLED", `funding:${f.id}:${label}:memo`, at, [
      { owner: fundingOwner(f.id), purpose: "ESCROW_HELD_CONTRA", amountMinor: memo },
      { owner: fundingOwner(f.id), purpose: "ESCROW_HELD", amountMinor: -memo },
    ], { releasedMinor: releasedMinor.toString(), refundedMinor: refundedMinor.toString() }),
    entry(f, "FEE_RECOGNISED", `funding:${f.id}:${label}:fee-recognised`, at, [
      { owner: PLATFORM, purpose: "COMMISSION_DEFERRED", amountMinor: share.fee },
      { owner: PLATFORM, purpose: "COMMISSION_PENDING", amountMinor: -share.fee },
      { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor: share.fee + share.vat },
      { owner: PLATFORM, purpose: "PLATFORM_REVENUE", amountMinor: -share.fee },
      { owner: PLATFORM, purpose: "VAT_PAYABLE", amountMinor: -share.vat },
    ]),
    entry(f, "FEE_REVERSED", `funding:${f.id}:${label}:fee-reversed`, at, [
      { owner: PLATFORM, purpose: "COMMISSION_DEFERRED", amountMinor: share.feeReversed },
      { owner: PLATFORM, purpose: "COMMISSION_PENDING", amountMinor: -share.feeReversed },
    ]),
  ].filter((e): e is JournalInput => e !== null);
}

/** Pay-after-approval fallback: the provider collected the milestone and the fee. */
export function collectedEntries(f: FundingFacts, at: Date): JournalInput[] {
  return [
    entry(f, "FEE_RECOGNISED", `funding:${f.id}:collected:fee-recognised`, at, [
      { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor: f.platformFeeMinor + f.vatMinor },
      { owner: PLATFORM, purpose: "PLATFORM_REVENUE", amountMinor: -f.platformFeeMinor },
      { owner: PLATFORM, purpose: "VAT_PAYABLE", amountMinor: -f.vatMinor },
    ]),
    entry(f, "PROCESSOR_CHARGE_COLLECTED", `funding:${f.id}:collected:processor-charge`, at, [
      { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor: f.businessChargesMinor ?? BigInt(0) },
      { owner: PLATFORM, purpose: "PROCESSOR_FEE_RECOVERIES", amountMinor: -(f.businessChargesMinor ?? BigInt(0)) },
    ]),
  ].filter((e): e is JournalInput => e !== null);
}

/**
 * Pay-after-approval: the processor refunded `refundMinor` of a collected payment of `totalMinor`
 * (milestone + fee + VAT + disclosed charges). Kintovo's fee and VAT are reversed in proportion
 * (DR-002 decision 15). The rest was paid out of Kintovo's processor balance on the business's
 * behalf; it is recorded as REFUND_RECOVERABLE until Finance confirms how the processor debits
 * refunds on split payments (provider question; docs/finance/24).
 */
export function collectionRefundEntries(f: FundingFacts, totalMinor: bigint, refundMinor: bigint, refundId: string, at: Date): JournalInput[] {
  const fee = prorateHalfUp(f.platformFeeMinor, refundMinor, totalMinor);
  const vat = prorateHalfUp(f.vatMinor, refundMinor, totalMinor);
  const charges = prorateHalfUp(f.businessChargesMinor ?? BigInt(0), refundMinor, totalMinor);
  return [entry(f, "COLLECTION_REFUNDED", `funding:${f.id}:refund:${refundId}`, at, [
    { owner: PLATFORM, purpose: "PLATFORM_REVENUE", amountMinor: fee },
    { owner: PLATFORM, purpose: "VAT_PAYABLE", amountMinor: vat },
    { owner: PLATFORM, purpose: "PROCESSOR_FEE_RECOVERIES", amountMinor: charges },
    { owner: PLATFORM, purpose: "REFUND_RECOVERABLE", amountMinor: refundMinor - fee - vat - charges },
    { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor: -refundMinor },
  ], { refundMinor: refundMinor.toString(), totalMinor: totalMinor.toString() })].filter((e): e is JournalInput => e !== null);
}

/**
 * A second successful payment for a funding that was already paid (audit H1): the money is not
 * Kintovo's; it is parked until refunded. Reversed by duplicateRefundedEntries.
 */
export function duplicatePaymentEntries(f: FundingFacts, amountMinor: bigint, attemptRef: string, at: Date): JournalInput[] {
  return [entry(f, "DUPLICATE_PAYMENT", `funding:${f.id}:duplicate:${attemptRef}`, at, [
    { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor },
    { owner: PLATFORM, purpose: "DUPLICATE_PAYMENTS_OWED", amountMinor: -amountMinor },
  ], { attemptRef })].filter((e): e is JournalInput => e !== null);
}

/** The duplicate payment (or part of it) was refunded to the business. */
export function duplicateRefundedEntries(f: FundingFacts, amountMinor: bigint, refundId: string, at: Date): JournalInput[] {
  return [entry(f, "DUPLICATE_REFUNDED", `funding:${f.id}:duplicate-refund:${refundId}`, at, [
    { owner: PLATFORM, purpose: "DUPLICATE_PAYMENTS_OWED", amountMinor },
    { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor: -amountMinor },
  ])].filter((e): e is JournalInput => e !== null);
}

/** A chargeback the provider debited from Kintovo's settlement. */
export function chargebackEntries(f: FundingFacts, amountMinor: bigint, eventId: string, at: Date): JournalInput[] {
  return [entry(f, "CHARGEBACK", `funding:${f.id}:chargeback:${eventId}`, at, [
    { owner: PLATFORM, purpose: "CHARGEBACKS", amountMinor },
    { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor: -amountMinor },
  ])].filter((e): e is JournalInput => e !== null);
}

/** A provider charge deducted from Kintovo's own settlement (Kintovo bears it). */
export function providerFeeEntries(f: FundingFacts, amountMinor: bigint, eventId: string, at: Date): JournalInput[] {
  return [entry(f, "PROVIDER_FEE", `funding:${f.id}:provider-fee:${eventId}`, at, [
    { owner: PLATFORM, purpose: "PROVIDER_FEES", amountMinor },
    { owner: PLATFORM, purpose: "PROVIDER_RECEIVABLE", amountMinor: -amountMinor },
  ])].filter((e): e is JournalInput => e !== null);
}

/** Money the provider reports that does not match the funding: parked in SUSPENSE for review. */
export function suspenseEntries(f: FundingFacts, reportedMinor: bigint, eventId: string, at: Date): JournalInput[] {
  return [entry(f, "SUSPENSE", `funding:${f.id}:suspense:${eventId}`, at, [
    { owner: fundingOwner(f.id), purpose: "UNMATCHED_AT_PROVIDER", amountMinor: reportedMinor },
    { owner: PLATFORM, purpose: "SUSPENSE", amountMinor: -reportedMinor },
  ], { reportedMinor: reportedMinor.toString() })].filter((e): e is JournalInput => e !== null);
}
