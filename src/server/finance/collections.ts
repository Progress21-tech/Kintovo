import { db } from "@/server/db";
import type { MilestoneFunding, PaymentAttempt, PaymentRefund, Prisma } from "@/generated/prisma/client";
import type { PaymentRefundStatus } from "@/generated/prisma/enums";
import { enqueue } from "@/server/outbox";
import { postJournalInTx } from "@/server/ledger";
import { pathTo } from "@/server/finance/funding-state";
import { activePaymentModel, factsOf, hasWalletTransfer, move } from "@/server/finance/funding";
import { collectionRefundEntries, duplicatePaymentEntries, duplicateRefundedEntries, providerFeeEntries, suspenseEntries } from "@/server/finance/funding-ledger";
import { financialPermission } from "@/server/finance/verification";
import { isRetryable, ProviderRejectedError } from "@/server/finance/provider-http";
import { paystackSandbox } from "@/server/finance/paystack";
import { processorFee, processorFeeEstimate } from "@/server/finance/processor-fees";
import { prorateHalfUp } from "@/server/finance/money";
import type { PaymentProcessorAdapter, ProcessorRefundState, RefundStatus } from "@/server/finance/payment-processor";

/**
 * Pay-after-approval collection through an ordinary payment processor (Stage 5B, Paystack
 * sandbox only). DR-002: this is the documented FALLBACK, not escrow.
 *
 * - Only PAY_AFTER_APPROVAL fundings are accepted. An escrow funding is refused before any
 *   attempt is created, so escrowed money never travels through a processor split.
 * - The business pays milestone + Kintovo fee + VAT + a disclosed payment-processing charge. The
 *   professional's subaccount receives exactly the milestone amount; Kintovo's split share must
 *   cover the processor's fee, so the professional is never the one who pays it (audit H2).
 * - Every result is confirmed by the processor's verify/fetch API, never by a webhook body.
 * - State changes go through funding.move (state machine, version lock, audit event, ledger)
 *   in one transaction; ledger effects have fixed keys, so replays add nothing.
 * - COLLECTED means the processor collected the money. It does NOT mean the professional has
 *   been paid: settlement to the subaccount is confirmed separately (PAID_TO_PROFESSIONAL,
 *   audit H3).
 * - Nothing here makes the pay-after-approval model active in production: the processor client
 *   refuses production, and the model setting is unchanged.
 */
type Tx = Prisma.TransactionClient;
export const PAYMENT_OUTBOX = { syncAttempt: "payment.sync-attempt", refundRetry: "payment.refund-retry" } as const;
/** How long an unconfirmed refund is looked for before Finance is asked to check it by hand. */
export const UNCERTAIN_REFUND_GRACE_MS = 30 * 60 * 1000;
/** A collected payment not confirmed as settled to the professional after this is flagged. */
export const SETTLEMENT_CONFIRMATION_DAYS = 3;

export class CollectionError extends Error {
  constructor(message: string) { super(message); this.name = "CollectionError"; }
}

async function lockCollection(tx: Tx, fundingId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`funding-success:${fundingId}`}))`;
}

export function assertNotEscrow(funding: Pick<MilestoneFunding, "model">) {
  if (funding.model !== "PAY_AFTER_APPROVAL") throw new CollectionError("Escrow fundings are never collected through an ordinary payment processor. They wait for an approved escrow provider.");
}

function processor(): PaymentProcessorAdapter { return paystackSandbox(); }

const OPEN_ATTEMPT = ["CREATED", "INITIALIZED", "PENDING"] as const;
const PAID_FAMILY = ["COLLECTED", "PAID_TO_PROFESSIONAL", "REFUND_REQUESTED", "REFUNDED", "CHARGED_BACK"];

async function verificationOf(tx: Tx, subject: { userId?: string; organisationId?: string }) {
  if (subject.userId) return tx.financialVerification.findUnique({ where: { userId_kind: { userId: subject.userId, kind: "INDIVIDUAL_KYC" } } });
  return tx.financialVerification.findUnique({ where: { organisationId_kind: { organisationId: subject.organisationId!, kind: "BUSINESS_KYB" } } });
}

/**
 * The business starts paying a DUE milestone. Returns the processor checkout link. Safe to call
 * again: an open attempt is reused, and the processor rejects a duplicate reference. Before a new
 * attempt replaces a failed or abandoned one, that earlier attempt is checked again with the
 * processor, because its checkout link may still have been used (audit H1).
 */
export async function initiateCollection(fundingId: string, actor: { id: string; email: string }, options: { callbackUrl?: string } = {}) {
  const before = await db.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId }, select: { model: true, status: true } });
  assertNotEscrow(before);
  if (before.status === "PAYMENT_FAILED") {
    const previous = await db.paymentAttempt.findFirst({ where: { fundingId, status: { in: ["FAILED", "ABANDONED"] } }, orderBy: { createdAt: "desc" } });
    if (previous) {
      let outcome: SyncResult["outcome"];
      try { outcome = (await syncPaymentAttempt(previous.id)).outcome; } catch (error) {
        if (isRetryable(error)) throw new CollectionError("The payment provider is unavailable. Please try again shortly.");
        if (error instanceof ProviderRejectedError && error.httpStatus === 404) outcome = "FAILED"; else throw error;
      }
      if (outcome === "PENDING") throw new CollectionError("Your previous payment is still being checked. Wait for confirmation before trying again.");
      if (outcome === "SUCCEEDED") throw new CollectionError("Your earlier payment has just gone through, so this milestone is already paid.");
    }
  }
  const prepared = await db.$transaction(async (tx) => {
    await lockCollection(tx, fundingId);
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    assertNotEscrow(funding);
    if (funding.holdReason) throw new CollectionError("This payment is on hold for review.");
    const mode = await activePaymentModel(tx, { organisationId: funding.organisationId, professionalUserId: funding.recipientUserId });
    if (mode !== "PAY_AFTER_APPROVAL" || await hasWalletTransfer(tx, funding.milestoneId)) {
      throw new CollectionError("Direct payment is unavailable for this milestone. Contact Finance before paying.");
    }
    const open = await tx.paymentAttempt.findFirst({ where: { fundingId, status: { in: [...OPEN_ATTEMPT] } }, orderBy: { createdAt: "desc" } });
    const resuming = open && funding.status === "PAYMENT_INITIATED";
    if (!resuming && !["DUE", "PAYMENT_FAILED"].includes(funding.status)) throw new CollectionError(`This milestone is ${funding.status}; it cannot be paid now.`);
    if (financialPermission("FUND_MILESTONE", await verificationOf(tx, { organisationId: funding.organisationId })) !== "ALLOWED") throw new CollectionError("The business must complete verification (KYB) before paying.");
    if (financialPermission("RECEIVE_RELEASE", await verificationOf(tx, { userId: funding.recipientUserId })) !== "ALLOWED") throw new CollectionError("The professional can't receive payments yet (verification or bank account pending).");
    const payout = await tx.payoutAccount.findFirst({ where: { userId: funding.recipientUserId, provider: "PAYSTACK", status: "ACTIVE", subaccountCode: { not: null } }, orderBy: { verifiedAt: "desc" } });
    if (!payout) throw new CollectionError("The professional has no active payout account at the payment provider.");
    if (resuming) {
      if (open.subaccountCode !== payout.subaccountCode) throw new CollectionError("The payout account changed. Contact Finance before continuing.");
      return { attempt: open, fresh: false };
    }
    const platformShareMinor = funding.totalDueMinor - funding.milestoneAmountMinor;
    // Audit H2: the processor takes its fee from Kintovo's share. If that share can't cover the
    // expected fee, the processor could take it from the professional, so the payment is refused.
    const expectedFee = processorFee(funding.totalDueMinor, await processorFeeEstimate(tx));
    if (platformShareMinor < expectedFee) throw new CollectionError("This payment can't be split safely: Kintovo's share wouldn't cover the payment processor's fee. Finance must review the fee settings.");
    const count = await tx.paymentAttempt.count({ where: { fundingId } });
    const attempt = await tx.paymentAttempt.create({ data: {
      fundingId, provider: "PAYSTACK", environment: "SANDBOX", reference: `KNTV-PAY-${funding.id}-${count + 1}`, assetCode: funding.assetCode,
      amountMinor: funding.totalDueMinor, recipientMinor: funding.milestoneAmountMinor, platformShareMinor, subaccountCode: payout.subaccountCode, createdById: actor.id,
    } });
    await move(tx, funding, "PAYMENT_INITIATED", { reason: "The business started paying the milestone.", actorId: actor.id, providerEventId: `attempt:${attempt.id}:initiated`, metadata: { attemptId: attempt.id } });
    await enqueue(tx, { type: PAYMENT_OUTBOX.syncAttempt, idempotencyKey: `${PAYMENT_OUTBOX.syncAttempt}:${attempt.id}`, payload: { attemptId: attempt.id }, runAfter: new Date(Date.now() + 15 * 60 * 1000) });
    return { attempt, fresh: true };
  });
  const { attempt } = prepared;
  if (attempt.authorizationUrl) return { attemptId: attempt.id, reference: attempt.reference, authorizationUrl: attempt.authorizationUrl };
  try {
    const result = await processor().initializePayment({
      reference: attempt.reference, email: actor.email, amountMinor: attempt.amountMinor, assetCode: attempt.assetCode,
      subaccountCode: attempt.subaccountCode!, platformShareMinor: attempt.platformShareMinor, callbackUrl: options.callbackUrl,
      metadata: { kintovo_funding: fundingId, kintovo_attempt: attempt.id },
    });
    if (result.reference !== attempt.reference) throw new CollectionError("Checkout reference could not be verified. Contact Finance before trying again.");
    if (result.alreadyInitialized) {
      await syncPaymentAttempt(attempt.id);
      return { attemptId: attempt.id, reference: attempt.reference, authorizationUrl: null };
    }
    await db.paymentAttempt.updateMany({ where: { id: attempt.id, status: "CREATED" }, data: { status: "INITIALIZED", authorizationUrl: result.authorizationUrl } });
    return { attemptId: attempt.id, reference: attempt.reference, authorizationUrl: result.authorizationUrl };
  } catch (error) {
    if (error instanceof CollectionError) throw error;
    if (isRetryable(error)) throw new CollectionError("The payment provider is unavailable. Please try again shortly.");
    await failAttempt(attempt.id, error instanceof Error ? error.message : "Rejected by the payment provider.");
    throw new CollectionError("The payment provider rejected this payment.");
  }
}

async function failAttempt(attemptId: string, reason: string, status: "FAILED" | "ABANDONED" = "FAILED") {
  await db.$transaction(async (tx) => {
    const attempt = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    if (!["CREATED", "INITIALIZED", "PENDING", "ABANDONED"].includes(attempt.status)) return;
    await tx.paymentAttempt.update({ where: { id: attemptId }, data: { status, failureReason: reason.slice(0, 300) } });
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId } });
    const latest = await tx.paymentAttempt.findFirst({ where: { fundingId: funding.id }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (funding.status === "PAYMENT_INITIATED" && latest?.id === attemptId) {
      await move(tx, funding, "PAYMENT_FAILED", { reason: `Payment ${status.toLowerCase()}.`, providerEventId: `attempt:${attemptId}:${status.toLowerCase()}` });
    }
  });
}

export type SyncResult = { outcome: "UNCHANGED" | "PENDING" | "SUCCEEDED" | "FAILED" | "ABANDONED" | "REVERSED" | "MISMATCH" | "DUPLICATE"; fundingStatus: string };

/**
 * Brings an attempt (and its funding) in line with the processor's verify API. Idempotent and
 * order-independent: duplicate, late and out-of-order webhooks all end in the same state. A
 * second successful attempt for an already-paid funding is never absorbed silently (audit H1).
 */
export async function syncPaymentAttempt(attemptId: string, options: { eventId?: string; now?: Date } = {}): Promise<SyncResult> {
  const now = options.now ?? new Date();
  const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
  if (attempt.status === "AMOUNT_MISMATCH" || attempt.status === "REVERSED") {
    const funding = await db.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId } });
    return { outcome: attempt.status === "REVERSED" ? "REVERSED" : "MISMATCH", fundingStatus: funding.status };
  }
  const reported = await processor().verifyPayment(attempt.reference);
  if (reported.reference !== attempt.reference) {
    throw new CollectionError("The provider returned a different payment reference. Verification is incomplete.");
  }
  const fundingNow = async () => (await db.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId }, select: { status: true } })).status;

  if (reported.state === "SUCCEEDED") {
    const mismatch = reported.amountMinor !== attempt.amountMinor || reported.assetCode !== attempt.assetCode || !attempt.subaccountCode || reported.subaccountCode !== attempt.subaccountCode;
    if (mismatch) {
      await db.$transaction(async (tx) => {
        await lockCollection(tx, attempt.fundingId);
        const current = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
        if (current.status === "AMOUNT_MISMATCH") return;
        const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId } });
        if (!["SUCCEEDED", "DUPLICATE", "REVERSED"].includes(current.status)) {
          await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "AMOUNT_MISMATCH", failureReason: "The processor reported a different amount, currency or settlement account." } });
          if (reported.assetCode === attempt.assetCode && reported.amountMinor && reported.amountMinor > BigInt(0)) {
            for (const journal of suspenseEntries(factsOf(funding), reported.amountMinor, `paystack-${attempt.reference}`, now)) await postJournalInTx(tx, journal);
          }
        }
        await tx.milestoneFunding.update({ where: { id: funding.id }, data: { holdReason: "PROVIDER_AMOUNT_MISMATCH" } });
        await tx.auditLog.create({ data: { action: "PAYMENT_PROVIDER_MISMATCH", entityType: "PaymentAttempt", entityId: attempt.id, metadata: { expectedMinor: attempt.amountMinor.toString(), reportedMinor: reported.amountMinor?.toString() ?? null, reportedAsset: reported.assetCode, subaccountMatches: reported.subaccountCode === attempt.subaccountCode } } });
      });
      return { outcome: "MISMATCH", fundingStatus: await fundingNow() };
    }
    const outcome = await db.$transaction(async (tx): Promise<"SUCCEEDED" | "DUPLICATE" | "MISMATCH" | "REVERSED"> => {
      // One success per funding: serialise success handling for this funding (audit H1).
      await lockCollection(tx, attempt.fundingId);
      const current = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
      if (current.status === "AMOUNT_MISMATCH") return "MISMATCH";
      if (current.status === "REVERSED") return "REVERSED";
      if (current.status === "DUPLICATE") return "DUPLICATE";
      const other = current.status === "SUCCEEDED" ? null : await tx.paymentAttempt.findFirst({ where: { fundingId: attempt.fundingId, status: "SUCCEEDED", id: { not: attempt.id } }, select: { id: true } });
      let funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId } });
      if (other) {
        await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "DUPLICATE", paidAt: reported.paidAt ?? now, providerTransactionId: reported.providerTransactionId, providerFeesMinor: reported.feesMinor, failureReason: "A second successful payment for a milestone that was already paid. Refund it to the business." } });
        for (const journal of duplicatePaymentEntries(factsOf(funding), reported.amountMinor ?? attempt.amountMinor, attempt.reference, now)) await postJournalInTx(tx, journal);
        await tx.milestoneFunding.updateMany({ where: { id: funding.id, holdReason: null }, data: { holdReason: "DUPLICATE_PAYMENT" } });
        await tx.auditLog.create({ data: { action: "PAYMENT_DUPLICATE_DETECTED", entityType: "PaymentAttempt", entityId: attempt.id, metadata: { fundingId: funding.id, firstAttemptId: other.id, amountMinor: (reported.amountMinor ?? attempt.amountMinor).toString(), note: "The professional's subaccount was also paid twice; recovering that share needs Finance." } } });
        return "DUPLICATE";
      }
      await tx.paymentAttempt.updateMany({ where: { id: attempt.id, status: { in: ["CREATED", "INITIALIZED", "PENDING", "ABANDONED", "FAILED"] } }, data: { status: "SUCCEEDED", paidAt: reported.paidAt ?? now, providerTransactionId: reported.providerTransactionId, providerFeesMinor: reported.feesMinor } });
      if (PAID_FAMILY.includes(funding.status)) return "SUCCEEDED";
      const path = pathTo(funding.model, funding.status, "COLLECTED");
      if (!path) {
        await tx.auditLog.create({ data: { action: "PAYMENT_STATE_UNREACHABLE", entityType: "MilestoneFunding", entityId: funding.id, metadata: { local: funding.status, reported: "SUCCEEDED", attemptId: attempt.id } } });
        return "SUCCEEDED";
      }
      for (const step of path) {
        const patch = step === "COLLECTED" ? { fundedMinor: attempt.amountMinor - funding.businessChargesMinor, feeRecognisedMinor: funding.platformFeeMinor } : undefined;
        funding = await move(tx, funding, step, { reason: `Processor reports the payment ${step === "COLLECTED" ? "succeeded" : "restarted"}.`, providerEventId: `paystack:${attempt.reference}:${step}`, patch, metadata: { attemptId: attempt.id, providerStatus: reported.providerStatus } });
      }
      if (reported.feesMinor && reported.feesMinor > BigInt(0)) {
        for (const journal of providerFeeEntries(factsOf(funding), reported.feesMinor, `paystack-${attempt.reference}`, now)) await postJournalInTx(tx, journal);
        // Audit H2: a fee larger than Kintovo's share means part of it may have come out of the
        // professional's settlement. Hold for Finance; never assume.
        if (reported.feesMinor > attempt.platformShareMinor) {
          await tx.milestoneFunding.update({ where: { id: funding.id }, data: { holdReason: "PROCESSOR_FEE_EXCEEDS_SHARE" } });
          await tx.auditLog.create({ data: { action: "PAYMENT_FEE_EXCEEDS_PLATFORM_SHARE", entityType: "PaymentAttempt", entityId: attempt.id, metadata: { feesMinor: reported.feesMinor.toString(), platformShareMinor: attempt.platformShareMinor.toString() } } });
        }
      }
      return "SUCCEEDED";
    });
    return { outcome, fundingStatus: await fundingNow() };
  }
  if (reported.state === "FAILED") { await failAttempt(attempt.id, `Processor status: ${reported.providerStatus}.`); return { outcome: "FAILED", fundingStatus: await fundingNow() }; }
  if (reported.state === "ABANDONED") {
    // Abandoned means the checkout was opened and not completed; the business may still finish it.
    // It only counts as failed after an hour, so a slow payer is not cut off. A late success is
    // still caught: by this sync, and before any new attempt is opened (initiateCollection).
    if (attempt.status === "ABANDONED" || now.getTime() - attempt.createdAt.getTime() > 60 * 60 * 1000) { await failAttempt(attempt.id, "Checkout abandoned.", "ABANDONED"); return { outcome: "ABANDONED", fundingStatus: await fundingNow() }; }
    return { outcome: "PENDING", fundingStatus: await fundingNow() };
  }
  if (reported.state === "REVERSED") {
    await db.$transaction(async (tx) => {
      await lockCollection(tx, attempt.fundingId);
      const changed = await tx.paymentAttempt.updateMany({
        where: { id: attempt.id, status: { notIn: ["AMOUNT_MISMATCH", "REVERSED"] } }, data: { status: "REVERSED" },
      });
      if (!changed.count) return;
      await tx.milestoneFunding.update({ where: { id: attempt.fundingId }, data: { holdReason: "PAYMENT_REVERSED" } });
      await tx.auditLog.create({ data: { action: "PAYMENT_REVERSED", entityType: "PaymentAttempt", entityId: attempt.id, metadata: { note: "Finance review required; no automatic chargeback accounting." } } });
    });
    return { outcome: "REVERSED", fundingStatus: await fundingNow() };
  }
  await db.paymentAttempt.updateMany({ where: { id: attempt.id, status: { in: ["CREATED", "INITIALIZED"] } }, data: { status: "PENDING" } });
  return { outcome: "PENDING", fundingStatus: await fundingNow() };
}

/**
 * Finance confirms that the professional's share was settled to their bank account (audit H3).
 * Until then a collected milestone is "paid by the business", not "paid out". `settlementReference`
 * is the processor's settlement or payout reference Finance checked.
 */
export async function confirmProfessionalSettlement(fundingId: string, actorId: string, settlementReference: string) {
  const reference = settlementReference.trim();
  if (!/^[A-Za-z0-9_\-:.]{3,100}$/.test(reference)) throw new CollectionError("Enter the processor's settlement reference.");
  return db.$transaction(async (tx) => {
    await lockCollection(tx, fundingId);
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    assertNotEscrow(funding);
    if (funding.status !== "COLLECTED") throw new CollectionError(`Only a collected payment can be confirmed as settled; this one is ${funding.status}.`);
    if (funding.holdReason) throw new CollectionError("This payment is on hold; resolve the hold first.");
    const refund = await tx.paymentRefund.findFirst({
      where: { attempt: { fundingId, status: "SUCCEEDED" }, status: { in: LIVE_REFUND } }, select: { id: true },
    });
    if (refund) throw new CollectionError("Reconcile the refund before confirming settlement.");
    const updated = await move(tx, funding, "PAID_TO_PROFESSIONAL", { reason: "Finance confirmed the professional's settlement.", actorId, providerEventId: `settlement:${reference}`, patch: { releasedMinor: funding.milestoneAmountMinor }, metadata: { settlementReference: reference } });
    await tx.auditLog.create({ data: { actorId, action: "PAYMENT_SETTLEMENT_CONFIRMED", entityType: "MilestoneFunding", entityId: funding.id, metadata: { settlementReference: reference } } });
    return updated;
  });
}

// ------------------------------------------------------------------------------------------
// Refunds (full and partial; and refunds of duplicate payments)
// ------------------------------------------------------------------------------------------

const LIVE_REFUND: PaymentRefundStatus[] = ["REQUESTED", "UNCERTAIN", "PENDING", "PROCESSING", "PROCESSED", "NEEDS_ATTENTION"];

async function createRefund(tx: Tx, attempt: PaymentAttempt, input: { idempotencyKey: string; actorId: string; reason: string; amountMinor?: bigint }) {
  // Serialise refund requests for one payment so two concurrent requests can't over-refund.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`refund:${attempt.id}`}))`;
  const again = await tx.paymentRefund.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
  if (again) {
    if (again.attemptId !== attempt.id || (input.amountMinor !== undefined && input.amountMinor !== again.amountMinor)) {
      throw new CollectionError("This refund key already belongs to a different request.");
    }
    return { row: again, full: false, created: false };
  }
  const taken = await tx.paymentRefund.aggregate({ where: { attemptId: attempt.id, status: { in: LIVE_REFUND } }, _sum: { amountMinor: true } });
  const already = taken._sum.amountMinor ?? BigInt(0);
  const remaining = attempt.amountMinor - already;
  const amount = input.amountMinor ?? remaining;
  if (amount <= BigInt(0) || amount > remaining) throw new CollectionError(`The refund must be more than zero and at most the ${formatKobo(remaining)} not yet refunded.`);
  const row = await tx.paymentRefund.create({ data: { attemptId: attempt.id, idempotencyKey: input.idempotencyKey, assetCode: attempt.assetCode, amountMinor: amount, reason: input.reason.slice(0, 300), requestedById: input.actorId } });
  return { row, full: already === BigInt(0) && amount === attempt.amountMinor, created: true };
}

const formatKobo = (minor: bigint) => `NGN ${(minor / BigInt(100)).toLocaleString("en-NG")}.${(minor % BigInt(100)).toString().padStart(2, "0")}`;

/**
 * Requests a refund of `amountMinor` (default: everything not yet refunded) of the collected
 * payment. `idempotencyKey` identifies the request: repeating it returns the same refund, and
 * refunds can never exceed what was collected.
 */
export async function requestCollectionRefund(fundingId: string, input: { idempotencyKey: string; actorId: string; reason: string; amountMinor?: bigint }) {
  const refund = await db.$transaction(async (tx) => {
    const existing = await tx.paymentRefund.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: { attempt: { select: { fundingId: true, status: true } } },
    });
    if (existing) {
      if (existing.attempt.fundingId !== fundingId || existing.attempt.status === "DUPLICATE" ||
          (input.amountMinor !== undefined && input.amountMinor !== existing.amountMinor)) {
        throw new CollectionError("This refund key already belongs to a different request.");
      }
      return existing;
    }
    await lockCollection(tx, fundingId);
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    assertNotEscrow(funding);
    if (funding.holdReason) throw new CollectionError("Resolve the payment hold before refunding.");
    if (funding.status === "PAID_TO_PROFESSIONAL") throw new CollectionError("This payment has settled. Finance must review recovery before refunding.");
    if (funding.status !== "COLLECTED") throw new CollectionError(`A refund needs a collected payment; this one is ${funding.status}.`);
    const attempt = await tx.paymentAttempt.findFirst({ where: { fundingId, status: "SUCCEEDED" }, orderBy: { paidAt: "desc" } });
    if (!attempt) throw new CollectionError("No successful payment was found for this milestone.");
    const { row, full, created } = await createRefund(tx, attempt, input);
    if (!created) return row;
    if (full && funding.status === "COLLECTED") await move(tx, funding, "REFUND_REQUESTED", { reason: input.reason.slice(0, 300), actorId: input.actorId, providerEventId: `refund-request:${input.idempotencyKey}`, metadata: { amountMinor: row.amountMinor.toString() } });
    await tx.auditLog.create({ data: { actorId: input.actorId, action: "PAYMENT_REFUND_REQUESTED", entityType: "PaymentRefund", entityId: row.id, metadata: { fundingId, amountMinor: row.amountMinor.toString(), full } } });
    return row;
  });
  if (refund.status === "REQUESTED" || refund.status === "UNCERTAIN") await submitRefund(refund.id);
  return db.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } });
}

/** Refunds a duplicate payment (audit H1) in full to the business. Funding state and fees are untouched. */
export async function refundDuplicatePayment(attemptId: string, input: { idempotencyKey: string; actorId: string; reason: string }) {
  const refund = await db.$transaction(async (tx) => {
    const existing = await tx.paymentRefund.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing && existing.attemptId !== attemptId) throw new CollectionError("This refund key already belongs to a different request.");
    const attempt = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    if (attempt.status !== "DUPLICATE") throw new CollectionError("Only a duplicate payment can be refunded this way.");
    if (existing) return existing;
    const { row } = await createRefund(tx, attempt, input);
    await tx.auditLog.create({ data: { actorId: input.actorId, action: "PAYMENT_DUPLICATE_REFUND_REQUESTED", entityType: "PaymentRefund", entityId: row.id, metadata: { attemptId, amountMinor: row.amountMinor.toString() } } });
    return row;
  });
  if (refund.status === "REQUESTED" || refund.status === "UNCERTAIN") await submitRefund(refund.id);
  return db.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } });
}

/**
 * Sends a refund to the processor AT MOST ONCE (audit C2).
 * - A REQUESTED refund is first claimed (REQUESTED -> UNCERTAIN, with a follow-up job) in its own
 *   transaction. Only the caller whose claim succeeds sends it, so concurrent callers (staff,
 *   job, webhook) can't send it twice, and a crash after sending leaves it UNCERTAIN, never
 *   REQUESTED.
 * - An UNCERTAIN refund is never sent again. It is looked up in the processor's refund list; if
 *   it is still not found after UNCERTAIN_REFUND_GRACE_MS, it becomes NEEDS_ATTENTION for Finance.
 */
export async function submitRefund(refundId: string, now = new Date()) {
  const refund = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, include: { attempt: true } });
  if (refund.status === "UNCERTAIN") return resolveUncertainRefund(refund, now);
  if (refund.status !== "REQUESTED") return refund.status;
  const claimed = await db.$transaction(async (tx) => {
    const claim = await tx.paymentRefund.updateMany({ where: { id: refund.id, status: "REQUESTED" }, data: { status: "UNCERTAIN", failureReason: "Sent to the processor; waiting for its confirmation." } });
    if (claim.count !== 1) return false;
    await enqueue(tx, { type: PAYMENT_OUTBOX.refundRetry, idempotencyKey: `${PAYMENT_OUTBOX.refundRetry}:${refund.id}`, payload: { refundId: refund.id }, runAfter: new Date(now.getTime() + 10 * 60 * 1000) });
    return true;
  });
  if (!claimed) return (await db.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } })).status;
  try {
    const result = await processor().refund({ transactionReference: refund.attempt.reference, amountMinor: refund.amountMinor, assetCode: refund.assetCode, note: `Kintovo refund ${refund.id}`, reference: refund.id });
    if (!result.providerRefundId || result.transactionReference !== refund.attempt.reference || result.amountMinor !== refund.amountMinor) {
      return applyRefundState(refund.id, "NEEDS_ATTENTION", null, "unverified", "Check the provider refund ID, original reference and amount before linking.");
    }
    return applyRefundState(refund.id, result.state, result.providerRefundId, result.providerStatus);
  } catch (error) {
    // Timeout or 5xx: the processor may or may not have created it. Stay UNCERTAIN; look it up later.
    if (isRetryable(error)) return "UNCERTAIN" as const;
    // A definite rejection (4xx): nothing was created.
    const message = error instanceof ProviderRejectedError ? error.message : "Rejected by the processor.";
    return applyRefundState(refund.id, "FAILED", null, "rejected", message);
  }
}

async function resolveUncertainRefund(refund: PaymentRefund & { attempt: PaymentAttempt }, now: Date) {
  let remote: RefundStatus[];
  try {
    remote = await processor().listRefunds({ from: new Date(refund.createdAt.getTime() - 5 * 60 * 1000), to: now });
  } catch (error) {
    if (isRetryable(error)) return "UNCERTAIN" as const;
    throw error;
  }
  const linked = new Set((await db.paymentRefund.findMany({ where: { attemptId: refund.attemptId, providerRefundId: { not: null } }, select: { providerRefundId: true } })).map((r) => r.providerRefundId));
  const matches = remote.filter((r) => r.providerRefundId && r.transactionReference === refund.attempt.reference && r.amountMinor === refund.amountMinor && !linked.has(r.providerRefundId));
  const found = matches.length === 1 ? matches[0] : null;
  if (found) return applyRefundState(refund.id, found.state, found.providerRefundId, found.providerStatus);
  if (now.getTime() - refund.createdAt.getTime() < UNCERTAIN_REFUND_GRACE_MS) return "UNCERTAIN" as const;
  await db.$transaction(async (tx) => {
    const moved = await tx.paymentRefund.updateMany({ where: { id: refund.id, status: "UNCERTAIN" }, data: { status: "NEEDS_ATTENTION", failureReason: "No unique match in the processor's refund list. Check the processor's dashboard, then link the refund or mark it as not sent. It is never re-sent automatically." } });
    if (moved.count === 1) await tx.auditLog.create({ data: { action: "PAYMENT_REFUND_UNCONFIRMED", entityType: "PaymentRefund", entityId: refund.id, metadata: { attemptId: refund.attemptId, amountMinor: refund.amountMinor.toString() } } });
  });
  return "NEEDS_ATTENTION" as const;
}

/**
 * Finance resolves a refund the processor never confirmed (NEEDS_ATTENTION or UNCERTAIN): either
 * link the refund it found in the processor's dashboard (checked against the processor's API),
 * or record that it was never sent, which frees the amount for a new refund request.
 */
export async function resolveUnconfirmedRefund(refundId: string, actorId: string, resolution: { providerRefundId: string } | { notSent: true; note: string }) {
  const refund = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, include: { attempt: true } });
  if (!["NEEDS_ATTENTION", "UNCERTAIN"].includes(refund.status) || refund.providerRefundId) throw new CollectionError("This refund doesn't need a manual decision.");
  if ("providerRefundId" in resolution) {
    if (await db.paymentRefund.findFirst({ where: { providerRefundId: resolution.providerRefundId }, select: { id: true } })) throw new CollectionError("That processor refund is already linked to another refund.");
    const remote = await processor().getRefund(resolution.providerRefundId);
    if (remote.providerRefundId !== resolution.providerRefundId || remote.transactionReference !== refund.attempt.reference) throw new CollectionError("That processor refund belongs to a different payment.");
    if (remote.amountMinor !== refund.amountMinor) throw new CollectionError("That processor refund is for a different amount.");
    await db.auditLog.create({ data: { actorId, action: "PAYMENT_REFUND_LINKED", entityType: "PaymentRefund", entityId: refund.id, metadata: { providerRefundId: resolution.providerRefundId } } });
    return applyRefundState(refund.id, remote.state, resolution.providerRefundId, remote.providerStatus);
  }
  if (resolution.note.trim().length < 8) throw new CollectionError("Explain how you confirmed it was not sent.");
  await db.auditLog.create({ data: { actorId, action: "PAYMENT_REFUND_MARKED_NOT_SENT", entityType: "PaymentRefund", entityId: refund.id, metadata: { note: resolution.note.slice(0, 300) } } });
  return applyRefundState(refund.id, "FAILED", null, "not-sent", `Finance confirmed it was not sent: ${resolution.note.slice(0, 200)}`);
}

/** Applies a processor refund state. Ledger and funding effects happen once (fixed keys). */
export async function applyRefundState(refundId: string, state: ProcessorRefundState, providerRefundId: string | null, providerStatus: string, failureReason?: string) {
  const mapped: PaymentRefundStatus = state;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`refund-state:${refundId}`}))`;
    const refund = await tx.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, include: { attempt: true } });
    if (refund.status === "PROCESSED" || refund.status === "FAILED") return refund.status;
    await tx.paymentRefund.update({ where: { id: refund.id }, data: { status: mapped, providerRefundId: providerRefundId ?? refund.providerRefundId, failureReason: failureReason?.slice(0, 300) ?? (mapped === "NEEDS_ATTENTION" ? `Processor status: ${providerStatus}` : mapped === "PROCESSED" || mapped === "PENDING" || mapped === "PROCESSING" ? null : refund.failureReason), processedAt: mapped === "PROCESSED" ? new Date() : null } });
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: refund.attempt.fundingId } });
    if (refund.attempt.status === "DUPLICATE") {
      // A refund of a duplicate payment: no fee or funding effect; release the parked money.
      if (mapped === "PROCESSED") {
        for (const journal of duplicateRefundedEntries(factsOf(funding), refund.amountMinor, refund.id, new Date())) await postJournalInTx(tx, journal);
        const outstanding = await tx.paymentAttempt.findMany({ where: { fundingId: funding.id, status: "DUPLICATE" }, include: { refunds: { where: { status: "PROCESSED" }, select: { amountMinor: true } } } });
        const allRefunded = outstanding.every((a) => a.refunds.reduce((s, r) => s + r.amountMinor, BigInt(0)) >= a.amountMinor);
        if (allRefunded && funding.holdReason === "DUPLICATE_PAYMENT") await tx.milestoneFunding.updateMany({ where: { id: funding.id, holdReason: "DUPLICATE_PAYMENT" }, data: { holdReason: null } });
      }
      return mapped;
    }
    if (mapped === "PROCESSED") {
      const processed = (await tx.paymentRefund.aggregate({ where: { attemptId: refund.attemptId, status: "PROCESSED" }, _sum: { amountMinor: true } }))._sum.amountMinor ?? BigInt(0);
      const fullyRefunded = processed >= refund.attempt.amountMinor;
      const facts = factsOf(funding);
      if (fullyRefunded) {
        // Audit M4: the last refund reverses exactly what is left, so rounding never leaves a residue.
        const earlier = await tx.paymentRefund.findMany({ where: { attemptId: refund.attemptId, status: "PROCESSED", id: { not: refund.id } }, select: { amountMinor: true } });
        const share = (total: bigint) => earlier.reduce((sum, r) => sum + prorateHalfUp(total, r.amountMinor, refund.attempt.amountMinor), BigInt(0));
        const remainingFacts = { ...facts, platformFeeMinor: facts.platformFeeMinor - share(facts.platformFeeMinor), vatMinor: facts.vatMinor - share(facts.vatMinor), businessChargesMinor: (facts.businessChargesMinor ?? BigInt(0)) - share(facts.businessChargesMinor ?? BigInt(0)) };
        for (const journal of collectionRefundEntries(remainingFacts, refund.amountMinor, refund.amountMinor, refund.id, new Date())) await postJournalInTx(tx, journal);
      } else {
        for (const journal of collectionRefundEntries(facts, refund.attempt.amountMinor, refund.amountMinor, refund.id, new Date())) await postJournalInTx(tx, journal);
      }
      if (fullyRefunded && (funding.status === "REFUND_REQUESTED" || funding.status === "COLLECTED")) {
        let current = funding;
        for (const step of pathTo(funding.model, funding.status, "REFUNDED") ?? []) {
          current = await move(tx, current, step, { reason: "Processor completed the refund of the whole payment.", providerEventId: `refund:${refund.id}:${step}`, patch: step === "REFUNDED" ? { refundedMinor: funding.milestoneAmountMinor, feeRecognisedMinor: BigInt(0), feeReversedMinor: funding.platformFeeMinor } : undefined });
        }
      }
    }
    if (mapped === "FAILED" && funding.status === "REFUND_REQUESTED") await move(tx, funding, "COLLECTED", { reason: "The refund failed; the payment stays collected.", providerEventId: `refund:${refund.id}:failed` });
    if (mapped === "NEEDS_ATTENTION") await tx.auditLog.create({ data: { action: "PAYMENT_REFUND_NEEDS_ATTENTION", entityType: "PaymentRefund", entityId: refund.id, metadata: { providerStatus } } });
    return mapped;
  });
}

/** Re-reads one refund from the processor (webhook hint or retry job). Never re-sends. */
export async function syncRefund(refundId: string, now = new Date()) {
  const refund = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId } });
  if (refund.status === "REQUESTED" || refund.status === "UNCERTAIN") return submitRefund(refund.id, now);
  if (!refund.providerRefundId || refund.status === "PROCESSED" || refund.status === "FAILED") return refund.status;
  const reported = await processor().getRefund(refund.providerRefundId);
  const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { id: refund.attemptId }, select: { reference: true } });
  if (reported.providerRefundId !== refund.providerRefundId || reported.transactionReference !== attempt.reference || reported.amountMinor !== refund.amountMinor) {
    return applyRefundState(refund.id, "NEEDS_ATTENTION", refund.providerRefundId, "mismatch", "Refund evidence does not match the original payment.");
  }
  return applyRefundState(refund.id, reported.state, refund.providerRefundId, reported.providerStatus);
}

// ------------------------------------------------------------------------------------------
// Webhook processing (called by provider-events for stored PAYSTACK events)
// ------------------------------------------------------------------------------------------

export async function processPaystackEvent(row: { eventType: string; reference: string | null; eventId: string }): Promise<{ outcome: "PROCESSED" | "UNKNOWN_REFERENCE" | "IGNORED"; note: string }> {
  const dispute = row.eventType.startsWith("charge.dispute.");
  if (dispute && !row.reference) return { outcome: "UNKNOWN_REFERENCE", note: "Dispute requires Finance review. Missing transaction reference." };
  if (!row.reference) return { outcome: "IGNORED", note: `No transaction reference in ${row.eventType}.` };
  const attempt = await db.paymentAttempt.findUnique({ where: { reference: row.reference } });
  if (!attempt) return { outcome: "UNKNOWN_REFERENCE", note: "No payment attempt has this reference; Finance review required." };
  if (dispute) {
    // A signed dispute is a reason to stop settlement, never proof of a debit or a refund.
    await db.$transaction(async tx => {
      await lockCollection(tx, attempt.fundingId);
      await tx.milestoneFunding.update({ where: { id: attempt.fundingId }, data: { holdReason: "PAYSTACK_DISPUTE" } });
      await tx.auditLog.create({ data: {
        action: "PAYSTACK_DISPUTE_REVIEW_REQUIRED", entityType: "MilestoneFunding", entityId: attempt.fundingId,
        metadata: { eventId: row.eventId, eventType: row.eventType, attemptId: attempt.id },
      } });
    });
    return { outcome: "PROCESSED", note: "Dispute held for Finance reconciliation. No funds moved." };
  }
  if (row.eventType.startsWith("refund.")) {
    const refunds = await db.paymentRefund.findMany({ where: { attemptId: attempt.id, status: { notIn: ["PROCESSED", "FAILED"] } } });
    const results: string[] = [];
    for (const refund of refunds) results.push(`${refund.id}:${await syncRefund(refund.id)}`);
    return { outcome: "PROCESSED", note: `Refunds synced: ${results.join(", ") || "none open"}.` };
  }
  const result = await syncPaymentAttempt(attempt.id, { eventId: row.eventId });
  return { outcome: "PROCESSED", note: `${result.outcome}: funding is ${result.fundingStatus}.` };
}

// ------------------------------------------------------------------------------------------
// Reconciliation against the processor's records
// ------------------------------------------------------------------------------------------

type Item = { kind: string; reference: string; detail: string; expected?: string; actual?: string };

/**
 * Compares Kintovo's attempts and refunds with the processor's transaction and refund lists for a
 * window (audit H7: every page is read, and a record just outside the window is looked up before
 * it is reported as missing). Also lists collected payments not yet confirmed as settled to the
 * professional (audit H3). It changes nothing.
 */
export async function reconcileCollections(window: { from: Date; to: Date }, now = new Date()) {
  const run = await db.reconciliationRun.create({ data: { scope: "PAYMENT_COLLECTION", provider: "PAYSTACK" } });
  const items: Item[] = [];
  const client = processor();
  const [remote, remoteRefunds] = await Promise.all([client.listTransactions(window), client.listRefunds(window)]);
  const local = await db.paymentAttempt.findMany({ where: { provider: "PAYSTACK", createdAt: { gte: window.from, lte: window.to } }, include: { refunds: true } });
  const byRef = new Map<string, PaymentAttempt & { refunds: PaymentRefund[] }>(local.map((a) => [a.reference, a]));
  const outside = remote.filter((r) => r.reference && !byRef.has(r.reference)).map((r) => r.reference);
  if (outside.length) for (const a of await db.paymentAttempt.findMany({ where: { reference: { in: outside } }, include: { refunds: true } })) byRef.set(a.reference, a);
  const remoteByRef = new Map(remote.map((r) => [r.reference, r]));
  for (const r of remote) {
    const a = byRef.get(r.reference);
    if (!a) {
      if (r.reference.startsWith("KNTV-PAY-") && r.state === "SUCCEEDED") items.push({ kind: "PAYMENT_MISSING_LOCALLY", reference: r.reference, detail: "The processor has a successful Kintovo payment that Kintovo has no record of.", actual: r.amountMinor?.toString() });
      continue;
    }
    if (r.state === "SUCCEEDED" && r.assetCode !== a.assetCode) items.push({ kind: "PAYMENT_CURRENCY_MISMATCH", reference: a.reference, detail: "Processor currency differs from the payment." });
    if (r.state === "SUCCEEDED" && (!a.subaccountCode || a.subaccountCode !== r.subaccountCode)) items.push({ kind: "PAYMENT_RECIPIENT_MISMATCH", reference: a.reference, detail: "Processor did not confirm the expected split recipient." });
    const localPaid = a.status === "SUCCEEDED" || a.status === "DUPLICATE";
    if ((r.state === "SUCCEEDED") !== localPaid) items.push({ kind: "PAYMENT_STATUS_MISMATCH", reference: a.reference, detail: `Attempt ${a.id} is ${a.status}; the processor reports ${r.providerStatus}.`, expected: a.status, actual: r.providerStatus });
    if (r.state === "SUCCEEDED" && r.amountMinor !== a.amountMinor) items.push({ kind: "PAYMENT_AMOUNT_MISMATCH", reference: a.reference, detail: `Attempt ${a.id}: the processor collected a different amount.`, expected: a.amountMinor.toString(), actual: r.amountMinor?.toString() ?? "none" });
  }
  for (const a of local) if ((a.status === "SUCCEEDED" || a.status === "DUPLICATE") && !remoteByRef.has(a.reference)) items.push({ kind: "PAYMENT_NOT_AT_PROVIDER", reference: a.reference, detail: `Attempt ${a.id} is ${a.status} but is not in the processor's list for the window.` });
  const remoteIds = remoteRefunds.map((r) => r.providerRefundId).filter(Boolean);
  const localRefunds = new Map((await db.paymentRefund.findMany({ where: { providerRefundId: { in: remoteIds } } })).map((r) => [r.providerRefundId!, r]));
  for (const rr of remoteRefunds) {
    const lr = localRefunds.get(rr.providerRefundId);
    if (!lr) { if (rr.transactionReference?.startsWith("KNTV-PAY-")) items.push({ kind: "REFUND_MISSING_LOCALLY", reference: rr.providerRefundId, detail: `The processor has a refund on ${rr.transactionReference} that Kintovo has no record of.`, actual: rr.amountMinor?.toString() }); continue; }
    if (rr.amountMinor !== lr.amountMinor) items.push({ kind: "REFUND_AMOUNT_MISMATCH", reference: lr.id, detail: `Refund ${lr.id}: the processor refunded a different amount.`, expected: lr.amountMinor.toString(), actual: rr.amountMinor?.toString() ?? "none" });
    if ((rr.state === "PROCESSED") !== (lr.status === "PROCESSED")) items.push({ kind: "REFUND_STATUS_MISMATCH", reference: lr.id, detail: `Refund ${lr.id} is ${lr.status}; the processor reports ${rr.providerStatus}.`, expected: lr.status, actual: rr.providerStatus });
  }
  const settleBefore = new Date(now.getTime() - SETTLEMENT_CONFIRMATION_DAYS * 86_400_000);
  const disputes = await db.milestoneFunding.findMany({ where: { holdReason: "PAYSTACK_DISPUTE" }, select: { reference: true } });
  for (const dispute of disputes) items.push({ kind: "PAYSTACK_DISPUTE", reference: dispute.reference, detail: "Review dispute outcome and settlement evidence with Paystack." });
  for (const f of await db.milestoneFunding.findMany({ where: { model: "PAY_AFTER_APPROVAL", status: "COLLECTED", statusChangedAt: { lt: settleBefore } }, select: { id: true, reference: true, statusChangedAt: true }, take: 200 })) {
    items.push({ kind: "SETTLEMENT_UNCONFIRMED", reference: f.reference, detail: `Funding ${f.id} was collected on ${f.statusChangedAt.toISOString().slice(0, 10)} but the professional's settlement is not confirmed.` });
  }
  if (items.length) await db.reconciliationItem.createMany({ data: items.map((i) => ({ runId: run.id, kind: i.kind, reference: i.reference, detail: i.detail, expected: i.expected ?? null, actual: i.actual ?? null })) });
  await db.reconciliationRun.update({ where: { id: run.id }, data: { checked: local.length, issueCount: items.length, finishedAt: new Date() } });
  return { runId: run.id, checked: local.length, issues: items };
}

