import { db } from "@/server/db";
import type { MilestoneFunding, PaymentAttempt, PaymentRefund, Prisma } from "@/generated/prisma/client";
import type { PaymentRefundStatus } from "@/generated/prisma/enums";
import { enqueue } from "@/server/outbox";
import { postJournalInTx } from "@/server/ledger";
import { pathTo } from "@/server/finance/funding-state";
import { factsOf, move } from "@/server/finance/funding";
import { collectionRefundEntries, providerFeeEntries, suspenseEntries } from "@/server/finance/funding-ledger";
import { financialPermission } from "@/server/finance/verification";
import { isRetryable, ProviderRejectedError } from "@/server/finance/provider-http";
import { paystackSandbox } from "@/server/finance/paystack";
import type { PaymentProcessorAdapter, ProcessorRefundState } from "@/server/finance/payment-processor";

/**
 * Pay-after-approval collection through an ordinary payment processor (Stage 5B, Paystack
 * sandbox only). DR-002: this is the documented FALLBACK, not escrow.
 *
 * - Only PAY_AFTER_APPROVAL fundings are accepted. An escrow funding is refused before any
 *   attempt is created, so escrowed money never travels through a processor split.
 * - The business pays milestone + Kintovo fee + VAT + disclosed charges. The professional's
 *   subaccount receives exactly the milestone amount; Kintovo keeps the rest as a flat split.
 * - Every result is confirmed by the processor's verify/fetch API, never by a webhook body.
 * - State changes go through funding.move (state machine, version lock, audit event, ledger)
 *   in one transaction; ledger effects have fixed keys, so replays add nothing.
 * - Nothing here makes the pay-after-approval model active in production: the processor client
 *   refuses production, and the model setting is unchanged.
 */
type Tx = Prisma.TransactionClient;
export const PAYMENT_OUTBOX = { syncAttempt: "payment.sync-attempt", refundRetry: "payment.refund-retry" } as const;

export class CollectionError extends Error {
  constructor(message: string) { super(message); this.name = "CollectionError"; }
}

export function assertNotEscrow(funding: Pick<MilestoneFunding, "model">) {
  if (funding.model !== "PAY_AFTER_APPROVAL") throw new CollectionError("Escrow fundings are never collected through an ordinary payment processor. They wait for an approved escrow provider.");
}

function processor(): PaymentProcessorAdapter { return paystackSandbox(); }

const OPEN_ATTEMPT = ["CREATED", "INITIALIZED", "PENDING"] as const;

async function verificationOf(tx: Tx, subject: { userId?: string; organisationId?: string }) {
  if (subject.userId) return tx.financialVerification.findUnique({ where: { userId_kind: { userId: subject.userId, kind: "INDIVIDUAL_KYC" } } });
  return tx.financialVerification.findUnique({ where: { organisationId_kind: { organisationId: subject.organisationId!, kind: "BUSINESS_KYB" } } });
}

/**
 * The business starts paying a DUE milestone. Returns the processor checkout link. Safe to call
 * again: an open attempt is reused, and the processor rejects a duplicate reference.
 */
export async function initiateCollection(fundingId: string, actor: { id: string; email: string }, options: { callbackUrl?: string } = {}) {
  const prepared = await db.$transaction(async (tx) => {
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    assertNotEscrow(funding);
    const open = await tx.paymentAttempt.findFirst({ where: { fundingId, status: { in: [...OPEN_ATTEMPT] } }, orderBy: { createdAt: "desc" } });
    if (open && funding.status === "PAYMENT_INITIATED") return { attempt: open, fresh: false };
    if (!["DUE", "PAYMENT_FAILED"].includes(funding.status)) throw new CollectionError(`This milestone is ${funding.status}; it cannot be paid now.`);
    if (funding.holdReason) throw new CollectionError("This payment is on hold for review.");
    if (financialPermission("FUND_MILESTONE", await verificationOf(tx, { organisationId: funding.organisationId })) !== "ALLOWED") throw new CollectionError("The business must complete verification (KYB) before paying.");
    if (financialPermission("RECEIVE_RELEASE", await verificationOf(tx, { userId: funding.recipientUserId })) !== "ALLOWED") throw new CollectionError("The professional can't receive payments yet (verification or bank account pending).");
    const payout = await tx.payoutAccount.findFirst({ where: { userId: funding.recipientUserId, provider: "PAYSTACK", status: "ACTIVE", subaccountCode: { not: null } }, orderBy: { verifiedAt: "desc" } });
    if (!payout) throw new CollectionError("The professional has no active payout account at the payment provider.");
    const count = await tx.paymentAttempt.count({ where: { fundingId } });
    const platformShareMinor = funding.totalDueMinor - funding.milestoneAmountMinor;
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
    if (result.alreadyInitialized) {
      await syncPaymentAttempt(attempt.id);
      return { attemptId: attempt.id, reference: attempt.reference, authorizationUrl: null };
    }
    await db.paymentAttempt.updateMany({ where: { id: attempt.id, status: "CREATED" }, data: { status: "INITIALIZED", authorizationUrl: result.authorizationUrl } });
    return { attemptId: attempt.id, reference: attempt.reference, authorizationUrl: result.authorizationUrl };
  } catch (error) {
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

export type SyncResult = { outcome: "UNCHANGED" | "PENDING" | "SUCCEEDED" | "FAILED" | "ABANDONED" | "REVERSED" | "MISMATCH"; fundingStatus: string };

/**
 * Brings an attempt (and its funding) in line with the processor's verify API. Idempotent and
 * order-independent: duplicate, late and out-of-order webhooks all end in the same state.
 */
export async function syncPaymentAttempt(attemptId: string, options: { eventId?: string; now?: Date } = {}): Promise<SyncResult> {
  const now = options.now ?? new Date();
  const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
  const reported = await processor().verifyPayment(attempt.reference);
  const fundingNow = async () => (await db.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId }, select: { status: true } })).status;

  if (reported.state === "SUCCEEDED") {
    const mismatch = reported.amountMinor !== attempt.amountMinor || reported.assetCode !== attempt.assetCode || (attempt.subaccountCode !== null && reported.subaccountCode !== null && reported.subaccountCode !== attempt.subaccountCode);
    if (mismatch) {
      await db.$transaction(async (tx) => {
        const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId } });
        await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "AMOUNT_MISMATCH", failureReason: "The processor reported a different amount, currency or settlement account." } });
        for (const journal of suspenseEntries(factsOf(funding), reported.amountMinor ?? BigInt(0), `paystack-${attempt.reference}`, now)) await postJournalInTx(tx, journal);
        await tx.milestoneFunding.update({ where: { id: funding.id }, data: { holdReason: "PROVIDER_AMOUNT_MISMATCH" } });
        await tx.auditLog.create({ data: { action: "PAYMENT_PROVIDER_MISMATCH", entityType: "PaymentAttempt", entityId: attempt.id, metadata: { expectedMinor: attempt.amountMinor.toString(), reportedMinor: reported.amountMinor?.toString() ?? null, reportedAsset: reported.assetCode, subaccountMatches: reported.subaccountCode === attempt.subaccountCode } } });
      });
      return { outcome: "MISMATCH", fundingStatus: await fundingNow() };
    }
    await db.$transaction(async (tx) => {
      await tx.paymentAttempt.updateMany({ where: { id: attempt.id, status: { in: ["CREATED", "INITIALIZED", "PENDING", "ABANDONED", "FAILED"] } }, data: { status: "SUCCEEDED", paidAt: reported.paidAt ?? now, providerTransactionId: reported.providerTransactionId, providerFeesMinor: reported.feesMinor } });
      let funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: attempt.fundingId } });
      if (["COLLECTED", "PAID_TO_PROFESSIONAL", "REFUND_REQUESTED", "REFUNDED", "CHARGED_BACK"].includes(funding.status)) return;
      const path = pathTo(funding.model, funding.status, "COLLECTED");
      if (!path) {
        await tx.auditLog.create({ data: { action: "PAYMENT_STATE_UNREACHABLE", entityType: "MilestoneFunding", entityId: funding.id, metadata: { local: funding.status, reported: "SUCCEEDED", attemptId: attempt.id } } });
        return;
      }
      for (const step of path) {
        const patch = step === "COLLECTED" ? { fundedMinor: attempt.amountMinor - funding.businessChargesMinor, feeRecognisedMinor: funding.platformFeeMinor } : undefined;
        funding = await move(tx, funding, step, { reason: `Processor reports the payment ${step === "COLLECTED" ? "succeeded" : "restarted"}.`, providerEventId: `paystack:${attempt.reference}:${step}`, patch, metadata: { attemptId: attempt.id, providerStatus: reported.providerStatus } });
      }
      if (reported.feesMinor && reported.feesMinor > BigInt(0)) for (const journal of providerFeeEntries(factsOf(funding), reported.feesMinor, `paystack-${attempt.reference}`, now)) await postJournalInTx(tx, journal);
    });
    return { outcome: "SUCCEEDED", fundingStatus: await fundingNow() };
  }
  if (reported.state === "FAILED") { await failAttempt(attempt.id, `Processor status: ${reported.providerStatus}.`); return { outcome: "FAILED", fundingStatus: await fundingNow() }; }
  if (reported.state === "ABANDONED") {
    // Abandoned means the checkout was opened and not completed; the business may still finish it.
    // It only counts as failed after an hour, so a slow payer is not cut off.
    if (now.getTime() - attempt.createdAt.getTime() > 60 * 60 * 1000) { await failAttempt(attempt.id, "Checkout abandoned.", "ABANDONED"); return { outcome: "ABANDONED", fundingStatus: await fundingNow() }; }
    return { outcome: "PENDING", fundingStatus: await fundingNow() };
  }
  if (reported.state === "REVERSED") {
    await db.$transaction(async (tx) => {
      await tx.paymentAttempt.update({ where: { id: attempt.id }, data: { status: "REVERSED" } });
      await tx.milestoneFunding.update({ where: { id: attempt.fundingId }, data: { holdReason: "PAYMENT_REVERSED" } });
      await tx.auditLog.create({ data: { action: "PAYMENT_REVERSED", entityType: "PaymentAttempt", entityId: attempt.id, metadata: { note: "Finance review required; no automatic chargeback accounting." } } });
    });
    return { outcome: "REVERSED", fundingStatus: await fundingNow() };
  }
  await db.paymentAttempt.updateMany({ where: { id: attempt.id, status: { in: ["CREATED", "INITIALIZED"] } }, data: { status: "PENDING" } });
  return { outcome: "PENDING", fundingStatus: await fundingNow() };
}

// ------------------------------------------------------------------------------------------
// Refunds (full and partial)
// ------------------------------------------------------------------------------------------

const LIVE_REFUND: PaymentRefundStatus[] = ["REQUESTED", "UNCERTAIN", "PENDING", "PROCESSING", "PROCESSED", "NEEDS_ATTENTION"];

/**
 * Requests a refund of `amountMinor` (default: everything not yet refunded) of the collected
 * payment. `idempotencyKey` identifies the request: repeating it returns the same refund, and
 * refunds can never exceed what was collected.
 */
export async function requestCollectionRefund(fundingId: string, input: { idempotencyKey: string; actorId: string; reason: string; amountMinor?: bigint }) {
  const refund = await db.$transaction(async (tx) => {
    const existing = await tx.paymentRefund.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) return existing;
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    assertNotEscrow(funding);
    if (!["COLLECTED", "PAID_TO_PROFESSIONAL"].includes(funding.status)) throw new CollectionError(`A refund needs a collected payment; this one is ${funding.status}.`);
    const attempt = await tx.paymentAttempt.findFirst({ where: { fundingId, status: "SUCCEEDED" }, orderBy: { paidAt: "desc" } });
    if (!attempt) throw new CollectionError("No successful payment was found for this milestone.");
    // Serialise refund requests for one payment so two concurrent requests can't over-refund.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`refund:${attempt.id}`}))`;
    const taken = await tx.paymentRefund.aggregate({ where: { attemptId: attempt.id, status: { in: LIVE_REFUND } }, _sum: { amountMinor: true } });
    const already = taken._sum.amountMinor ?? BigInt(0);
    const remaining = attempt.amountMinor - already;
    const amount = input.amountMinor ?? remaining;
    if (amount <= BigInt(0) || amount > remaining) throw new CollectionError(`The refund must be between ₦0.01 and the ${remaining.toString()} kobo not yet refunded.`);
    const full = already === BigInt(0) && amount === attempt.amountMinor;
    if (full && funding.status === "COLLECTED") await move(tx, funding, "REFUND_REQUESTED", { reason: input.reason.slice(0, 300), actorId: input.actorId, providerEventId: `refund-request:${input.idempotencyKey}`, metadata: { amountMinor: amount.toString() } });
    const row = await tx.paymentRefund.create({ data: { attemptId: attempt.id, idempotencyKey: input.idempotencyKey, assetCode: attempt.assetCode, amountMinor: amount, reason: input.reason.slice(0, 300), requestedById: input.actorId } });
    await tx.auditLog.create({ data: { actorId: input.actorId, action: "PAYMENT_REFUND_REQUESTED", entityType: "PaymentRefund", entityId: row.id, metadata: { fundingId, amountMinor: amount.toString(), full } } });
    return row;
  });
  if (refund.status === "REQUESTED" || refund.status === "UNCERTAIN") await submitRefund(refund.id);
  return db.paymentRefund.findUniqueOrThrow({ where: { id: refund.id } });
}

/**
 * Sends a refund to the processor exactly once. Processors offer no idempotency key for refunds,
 * so after an uncertain outcome (timeout, 5xx) the processor's refund list is searched for this
 * refund before anything is sent again.
 */
export async function submitRefund(refundId: string, now = new Date()) {
  const refund = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, include: { attempt: true } });
  if (refund.status !== "REQUESTED" && refund.status !== "UNCERTAIN") return refund.status;
  const client = processor();
  try {
    if (refund.status === "UNCERTAIN") {
      const linked = new Set((await db.paymentRefund.findMany({ where: { attemptId: refund.attemptId, providerRefundId: { not: null } }, select: { providerRefundId: true } })).map((r) => r.providerRefundId));
      const found = (await client.listRefunds({ from: new Date(refund.createdAt.getTime() - 5 * 60 * 1000), to: now }))
        .find((r) => r.transactionReference === refund.attempt.reference && r.amountMinor === refund.amountMinor && !linked.has(r.providerRefundId));
      if (found) return applyRefundState(refund.id, found.state, found.providerRefundId, found.providerStatus);
    }
    const result = await client.refund({ transactionReference: refund.attempt.reference, amountMinor: refund.amountMinor, assetCode: refund.assetCode, note: `Kintovo refund ${refund.id}`, reference: refund.id });
    return applyRefundState(refund.id, result.state, result.providerRefundId, result.providerStatus);
  } catch (error) {
    if (isRetryable(error)) {
      await db.$transaction(async (tx) => {
        await tx.paymentRefund.update({ where: { id: refund.id }, data: { status: "UNCERTAIN", failureReason: "The processor did not confirm the refund; it is checked before any retry." } });
        await enqueue(tx, { type: PAYMENT_OUTBOX.refundRetry, idempotencyKey: `${PAYMENT_OUTBOX.refundRetry}:${refund.id}`, payload: { refundId: refund.id }, runAfter: new Date(now.getTime() + 10 * 60 * 1000) });
      });
      return "UNCERTAIN" as const;
    }
    const message = error instanceof ProviderRejectedError ? error.message : "Rejected by the processor.";
    return applyRefundState(refund.id, "FAILED", null, "rejected", message);
  }
}

/** Applies a processor refund state. Ledger and funding effects happen once (fixed keys). */
export async function applyRefundState(refundId: string, state: ProcessorRefundState, providerRefundId: string | null, providerStatus: string, failureReason?: string) {
  const mapped: PaymentRefundStatus = state;
  return db.$transaction(async (tx) => {
    const refund = await tx.paymentRefund.findUniqueOrThrow({ where: { id: refundId }, include: { attempt: true } });
    if (refund.status === "PROCESSED" || refund.status === "FAILED") return refund.status;
    await tx.paymentRefund.update({ where: { id: refund.id }, data: { status: mapped, providerRefundId: providerRefundId ?? refund.providerRefundId, failureReason: failureReason?.slice(0, 300) ?? (mapped === "NEEDS_ATTENTION" ? `Processor status: ${providerStatus}` : refund.failureReason), processedAt: mapped === "PROCESSED" ? new Date() : null } });
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: refund.attempt.fundingId } });
    if (mapped === "PROCESSED") {
      for (const journal of collectionRefundEntries(factsOf(funding), refund.attempt.amountMinor, refund.amountMinor, refund.id, new Date())) await postJournalInTx(tx, journal);
      // Fully refunded (in one refund or several): the funding ends REFUNDED.
      const processed = (await tx.paymentRefund.aggregate({ where: { attemptId: refund.attemptId, status: "PROCESSED" }, _sum: { amountMinor: true } }))._sum.amountMinor ?? BigInt(0);
      if (processed >= refund.attempt.amountMinor && (funding.status === "REFUND_REQUESTED" || funding.status === "COLLECTED")) {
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

/** Re-reads one refund from the processor (webhook hint or retry job). */
export async function syncRefund(refundId: string) {
  const refund = await db.paymentRefund.findUniqueOrThrow({ where: { id: refundId } });
  if (refund.status === "REQUESTED" || refund.status === "UNCERTAIN") return submitRefund(refund.id);
  if (!refund.providerRefundId || refund.status === "PROCESSED" || refund.status === "FAILED") return refund.status;
  const reported = await processor().getRefund(refund.providerRefundId);
  return applyRefundState(refund.id, reported.state, refund.providerRefundId, reported.providerStatus);
}

// ------------------------------------------------------------------------------------------
// Webhook processing (called by provider-events for stored PAYSTACK events)
// ------------------------------------------------------------------------------------------

export async function processPaystackEvent(row: { eventType: string; reference: string | null; eventId: string }): Promise<{ outcome: "PROCESSED" | "UNKNOWN_REFERENCE" | "IGNORED"; note: string }> {
  if (!row.reference) return { outcome: "IGNORED", note: `No transaction reference in ${row.eventType}.` };
  const attempt = await db.paymentAttempt.findUnique({ where: { reference: row.reference } });
  if (!attempt) return { outcome: "UNKNOWN_REFERENCE", note: "No payment attempt has this reference; Finance review required." };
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

/** Compares Kintovo's attempts and refunds in a window with the processor's transaction and refund lists. */
export async function reconcileCollections(window: { from: Date; to: Date }) {
  const run = await db.reconciliationRun.create({ data: { scope: "PAYMENT_COLLECTION", provider: "PAYSTACK" } });
  const items: Item[] = [];
  const client = processor();
  const [remote, remoteRefunds] = await Promise.all([client.listTransactions(window), client.listRefunds(window)]);
  const local = await db.paymentAttempt.findMany({ where: { provider: "PAYSTACK", createdAt: { gte: window.from, lte: window.to } }, include: { refunds: true } });
  const byRef = new Map(local.map((a) => [a.reference, a]));
  const remoteByRef = new Map(remote.map((r) => [r.reference, r]));
  for (const r of remote) {
    const a = byRef.get(r.reference) as (PaymentAttempt & { refunds: PaymentRefund[] }) | undefined;
    if (!a) {
      if (r.reference.startsWith("KNTV-PAY-") && r.state === "SUCCEEDED") items.push({ kind: "PAYMENT_MISSING_LOCALLY", reference: r.reference, detail: "The processor has a successful Kintovo payment that Kintovo has no record of.", actual: r.amountMinor?.toString() });
      continue;
    }
    const localSucceeded = a.status === "SUCCEEDED";
    if ((r.state === "SUCCEEDED") !== localSucceeded) items.push({ kind: "PAYMENT_STATUS_MISMATCH", reference: a.reference, detail: `Attempt ${a.id} is ${a.status}; the processor reports ${r.providerStatus}.`, expected: a.status, actual: r.providerStatus });
    if (r.state === "SUCCEEDED" && r.amountMinor !== a.amountMinor) items.push({ kind: "PAYMENT_AMOUNT_MISMATCH", reference: a.reference, detail: `Attempt ${a.id}: the processor collected a different amount.`, expected: a.amountMinor.toString(), actual: r.amountMinor?.toString() ?? "none" });
  }
  for (const a of local) if (a.status === "SUCCEEDED" && !remoteByRef.has(a.reference)) items.push({ kind: "PAYMENT_NOT_AT_PROVIDER", reference: a.reference, detail: `Attempt ${a.id} is SUCCEEDED but is not in the processor's list for the window.` });
  const localRefunds = new Map(local.flatMap((a) => a.refunds).filter((r) => r.providerRefundId).map((r) => [r.providerRefundId!, r]));
  for (const rr of remoteRefunds) {
    const lr = localRefunds.get(rr.providerRefundId);
    if (!lr) { if (rr.transactionReference?.startsWith("KNTV-PAY-")) items.push({ kind: "REFUND_MISSING_LOCALLY", reference: rr.providerRefundId, detail: `The processor has a refund on ${rr.transactionReference} that Kintovo has no record of.`, actual: rr.amountMinor?.toString() }); continue; }
    if (rr.amountMinor !== lr.amountMinor) items.push({ kind: "REFUND_AMOUNT_MISMATCH", reference: lr.id, detail: `Refund ${lr.id}: the processor refunded a different amount.`, expected: lr.amountMinor.toString(), actual: rr.amountMinor?.toString() ?? "none" });
    if ((rr.state === "PROCESSED") !== (lr.status === "PROCESSED")) items.push({ kind: "REFUND_STATUS_MISMATCH", reference: lr.id, detail: `Refund ${lr.id} is ${lr.status}; the processor reports ${rr.providerStatus}.`, expected: lr.status, actual: rr.providerStatus });
  }
  if (items.length) await db.reconciliationItem.createMany({ data: items.map((i) => ({ runId: run.id, kind: i.kind, reference: i.reference, detail: i.detail, expected: i.expected ?? null, actual: i.actual ?? null })) });
  await db.reconciliationRun.update({ where: { id: run.id }, data: { checked: local.length, issueCount: items.length, finishedAt: new Date() } });
  return { runId: run.id, checked: local.length, issues: items };
}
