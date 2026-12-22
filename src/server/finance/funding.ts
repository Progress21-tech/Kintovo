import { inSandboxPaymentScope } from "@/server/finance/sandbox";
import { db } from "@/server/db";
import type { MilestoneFunding, Prisma } from "@/generated/prisma/client";
import type { FundingModel, FundingStatus } from "@/generated/prisma/enums";
import { enqueue } from "@/server/outbox";
import { postJournalInTx } from "@/server/ledger";
import { assertPaymentAsset, MoneyError } from "@/server/finance/money";
import { calculateMilestoneCharge, vatOnFeeBps } from "@/server/finance/fees";
import { assertTransition, pathTo } from "@/server/finance/funding-state";
import { chargebackEntries, collectedEntries, feeShare, fundedEntries, settlementEntries, suspenseEntries, type FundingFacts } from "@/server/finance/funding-ledger";
import { getEscrowProvider, type ProviderFundingStatus } from "@/server/finance/escrow-provider";
import { processorChargeFor, processorFeeEstimate } from "@/server/finance/processor-fees";
import { financialPermission } from "@/server/finance/verification";

/**
 * Milestone funding service (Stage 5A, DR-002).
 *
 * - Every state change goes through `move()`: checked against the state machine, guarded by an
 *   optimistic version check, written with an audit event, and posted to the ledger in the SAME
 *   transaction. A replayed or concurrent change cannot apply twice.
 * - Provider instructions (release, refund, split, dispute) are queued in the outbox in the same
 *   transaction and executed afterwards; the outcome is always confirmed by querying the provider's
 *   status (`syncFunding`), never by trusting a redirect or a webhook body.
 * - Kintovo never holds the money. Escrowed amounts appear only in memorandum accounts.
 */
type Tx = Prisma.TransactionClient;
type Funding = MilestoneFunding;

export const PAYMENT_MODEL_SETTING = "payment_model";
export const REVIEW_WINDOW_SETTING = "escrow_review_window_days";
export const ESCROW_OUTBOX = { release: "escrow.release", refund: "escrow.refund", split: "escrow.split", dispute: "escrow.dispute" } as const;

export class FundingConflictError extends Error {
  constructor() { super("This payment changed while it was being updated. Refresh and try again."); this.name = "FundingConflictError"; }
}

type SettingsClient = Tx | typeof db;

/**
 * The active payment model for a payment between these parties, or null (the default: no funding
 * records are created). With the production sandbox on, the model applies only to tester-only
 * payments (inSandboxPaymentScope), so real users are unaffected by sandbox testing.
 */
export async function activePaymentModel(client: SettingsClient, parties: { organisationId: string; professionalUserId: string }): Promise<FundingModel | null> {
  const mode = await paymentMode(client, parties);
  return mode === "WALLET" ? null : mode;
}

/**
 * The payment mode for these parties: a funding model (escrow or pay-after-approval through
 * Paystack), WALLET (Paga virtual accounts, DR-004, src/server/wallet.ts), or null. Exactly one
 * mode applies, so a milestone is never paid both ways.
 */
export type PaymentMode = FundingModel | "WALLET";
export async function paymentMode(client: SettingsClient, parties: { organisationId: string; professionalUserId: string }): Promise<PaymentMode | null> {
  if (!(await inSandboxPaymentScope(client, parties))) return null;
  const row = await client.platformSetting.findUnique({ where: { key: PAYMENT_MODEL_SETTING } });
  const model = (row?.value as Record<string, unknown> | null)?.model;
  return model === "THIRD_PARTY_ESCROW" || model === "PAY_AFTER_APPROVAL" || model === "WALLET" ? model : null;
}

/**
 * Review window before automatic release (DR-002 decision 14). No duration is approved, so this
 * returns null unless a setting exists, and nothing schedules automatic releases in Stage 5A.
 */
export async function reviewWindowDays(client: SettingsClient): Promise<number | null> {
  const row = await client.platformSetting.findUnique({ where: { key: REVIEW_WINDOW_SETTING } });
  const days = (row?.value as Record<string, unknown> | null)?.days;
  return typeof days === "number" && Number.isSafeInteger(days) && days > 0 && days <= 60 ? days : null;
}

/** Pure check: has the review window passed without a dispute? */
export function reviewWindowElapsed(input: { submittedAt: Date; days: number; now: Date; disputed: boolean }) {
  return !input.disputed && input.now.getTime() >= input.submittedAt.getTime() + input.days * 24 * 60 * 60 * 1000;
}

export function factsOf(funding: Pick<Funding, "id" | "assetCode" | "milestoneAmountMinor" | "platformFeeMinor" | "vatMinor"> & Partial<Pick<Funding, "businessChargesMinor">>): FundingFacts {
  return { id: funding.id, assetCode: funding.assetCode, milestoneAmountMinor: funding.milestoneAmountMinor, platformFeeMinor: funding.platformFeeMinor, vatMinor: funding.vatMinor, businessChargesMinor: funding.businessChargesMinor ?? BigInt(0) };
}

// Both payment paths must claim the same milestone before creating their durable record.
export async function lockMilestonePayment(tx: Tx, milestoneId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`milestone-payment:${milestoneId}`}))`;
}

export async function hasWalletTransfer(tx: Tx, milestoneId: string) {
  const obligation = await tx.compensationObligation.findUnique({
    where: { milestoneId }, select: { pagaTransfer: { select: { id: true } } },
  });
  return Boolean(obligation?.pagaTransfer);
}

const heldMinor = (f: Pick<Funding, "milestoneAmountMinor" | "platformFeeMinor" | "vatMinor">) => f.milestoneAmountMinor + f.platformFeeMinor + f.vatMinor;

/**
 * Creates the funding record for a milestone when a payment model is active. Returns null, with
 * the reason, when funding is not available: no model active, a non-payment currency (the pilot
 * is NGN only), or no approved fee snapshot. Call inside the transaction that creates the milestone.
 */
export async function createFundingForMilestone(tx: Tx, milestoneId: string): Promise<{ funding: Funding | null; reason?: string }> {
  await lockMilestonePayment(tx, milestoneId);
  const existing = await tx.milestoneFunding.findUnique({ where: { milestoneId } });
  if (existing) return { funding: existing };
  if (await hasWalletTransfer(tx, milestoneId)) {
    return { funding: null, reason: "A wallet transfer already exists for this milestone." };
  }
  const milestone = await tx.milestone.findUnique({ where: { id: milestoneId }, select: { id: true, currency: true, amountMinor: true, platformFeeBps: true, platformFeeMinMinor: true, platformFeeMaxMinor: true, project: { select: { organisationId: true } }, assignedProfile: { select: { userId: true } } } });
  if (!milestone?.assignedProfile) return { funding: null, reason: "The milestone has no assigned professional." };
  const model = await activePaymentModel(tx, { organisationId: milestone.project.organisationId, professionalUserId: milestone.assignedProfile.userId });
  if (!model) return { funding: null, reason: "No payment model is active." };
  try { assertPaymentAsset(milestone.currency); } catch (error) { if (error instanceof MoneyError) return { funding: null, reason: error.message }; throw error; }
  if (milestone.amountMinor === null || milestone.amountMinor <= BigInt(0)) return { funding: null, reason: "The milestone has no payable amount." };
  if (milestone.platformFeeBps === null) return { funding: null, reason: "No approved platform fee rate was snapshotted for this milestone." };
  // Escrow fundings name the escrow provider; pay-after-approval fundings are collected by an
  // ordinary payment processor chosen at payment time and never touch the escrow adapter.
  const escrow = model === "THIRD_PARTY_ESCROW" ? getEscrowProvider() : null;
  const rate = { bps: milestone.platformFeeBps, minMinor: milestone.platformFeeMinMinor, maxMinor: milestone.platformFeeMaxMinor };
  const vatBps = await vatOnFeeBps(tx);
  let charge = calculateMilestoneCharge({ milestoneMinor: milestone.amountMinor, assetCode: milestone.currency, rate, vatBps });
  if (model === "PAY_AFTER_APPROVAL") {
    const processing = processorChargeFor(charge.totalDueMinor, await processorFeeEstimate(tx));
    charge = calculateMilestoneCharge({ milestoneMinor: milestone.amountMinor, assetCode: milestone.currency, rate, vatBps, businessCharges: [{ kind: "PAYMENT_PROCESSING", amountMinor: processing }] });
  }
  const funding = await tx.milestoneFunding.create({ data: {
    reference: `MLF-${milestone.id}`, milestoneId: milestone.id, organisationId: milestone.project.organisationId, recipientUserId: milestone.assignedProfile.userId,
    model, assetCode: milestone.currency, milestoneAmountMinor: charge.milestoneMinor, platformFeeBps: charge.feeBps, platformFeeMinor: charge.platformFeeMinor,
    vatMinor: charge.vatOnFeeMinor, businessChargesMinor: charge.businessChargesMinor, totalDueMinor: charge.totalDueMinor, provider: escrow?.name ?? "PROCESSOR", simulated: escrow?.simulated ?? true,
  } });
  await tx.auditLog.create({ data: { action: "MILESTONE_FUNDING_CREATED", entityType: "MilestoneFunding", entityId: funding.id, metadata: { model, assetCode: funding.assetCode, totalDueMinor: funding.totalDueMinor.toString() } } });
  return { funding };
}

type MoveInfo = { reason: string; actorId?: string | null; providerEventId?: string | null; patch?: Prisma.MilestoneFundingUpdateManyMutationInput; metadata?: Record<string, unknown>; at?: Date };

/** Ledger effects of entering a state. */
function entriesFor(funding: Funding, to: FundingStatus, patch: MoveInfo["patch"], at: Date) {
  const facts = factsOf(funding);
  if (funding.model === "THIRD_PARTY_ESCROW") {
    if (to === "FUNDED_IN_ESCROW") return fundedEntries(facts, at);
    if (to === "RELEASED") return settlementEntries(facts, funding.milestoneAmountMinor, at, "released");
    if (to === "REFUNDED") return settlementEntries(facts, BigInt(0), at, "refunded");
    if (to === "PARTIALLY_RELEASED") return settlementEntries(facts, patch?.releasedMinor as bigint, at, "split");
    return [];
  }
  if (to === "COLLECTED") return collectedEntries(facts, at);
  return [];
}

/** The one place a funding changes state. */
export async function move(tx: Tx, funding: Funding, to: FundingStatus, info: MoveInfo): Promise<Funding> {
  assertTransition(funding.model, funding.status, to);
  const at = info.at ?? new Date();
  const updated = await tx.milestoneFunding.updateMany({ where: { id: funding.id, version: funding.version, status: funding.status }, data: { ...info.patch, status: to, version: { increment: 1 }, statusChangedAt: at } });
  if (updated.count !== 1) throw new FundingConflictError();
  await tx.milestoneFundingEvent.create({ data: { fundingId: funding.id, fromStatus: funding.status, toStatus: to, reason: info.reason.slice(0, 500), actorId: info.actorId ?? null, providerEventId: info.providerEventId ?? null, idempotencyKey: `funding:${funding.id}:v${funding.version}:${to}`, metadata: info.metadata as Prisma.InputJsonValue | undefined } });
  for (const journal of entriesFor(funding, to, info.patch, at)) await postJournalInTx(tx, journal);
  return tx.milestoneFunding.findUniqueOrThrow({ where: { id: funding.id } });
}

async function verificationFor(tx: Tx, subject: { userId?: string; organisationId?: string }) {
  if (subject.userId) return tx.financialVerification.findUnique({ where: { userId_kind: { userId: subject.userId, kind: "INDIVIDUAL_KYC" } } });
  return tx.financialVerification.findUnique({ where: { organisationId_kind: { organisationId: subject.organisationId!, kind: "BUSINESS_KYB" } } });
}

/** Business asks to fund a milestone (escrow model). Requires business KYB (DR-002 decision 7). */
export async function requestFunding(fundingId: string, actorId: string) {
  const funding = await db.$transaction(async (tx) => {
    const current = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    if (current.model !== "THIRD_PARTY_ESCROW") throw new Error("Only escrow fundings are funded before work.");
    if (current.status === "FUNDING_REQUESTED") return current;
    const permission = financialPermission("FUND_MILESTONE", await verificationFor(tx, { organisationId: current.organisationId }));
    if (permission !== "ALLOWED") throw new Error("The business must complete verification (KYB) before funding milestones.");
    return move(tx, current, "FUNDING_REQUESTED", { reason: "Business requested to fund the milestone.", actorId });
  });
  // Outside the transaction: the provider call is idempotent on our reference, so a retry is safe.
  const provider = getEscrowProvider(funding.provider);
  const { providerReference } = await provider.createFunding({ reference: funding.reference, assetCode: funding.assetCode, securedMinor: heldMinor(funding), chargesMinor: funding.businessChargesMinor, milestoneMinor: funding.milestoneAmountMinor });
  if (funding.providerReference !== providerReference) await db.milestoneFunding.update({ where: { id: funding.id }, data: { providerReference } });
  return { ...funding, providerReference };
}

export type SyncOutcome = "NO_REFERENCE" | "UNCHANGED" | "ADVANCED" | "MISMATCH" | "UNREACHABLE";

function targetFor(local: FundingStatus, reported: ProviderFundingStatus["state"]): FundingStatus | null {
  switch (reported) {
    case "PENDING": return null;
    case "PROCESSING": return null;
    case "FUNDED": return ["FUNDING_REQUESTED", "FUNDING_FAILED"].includes(local) ? "FUNDED_IN_ESCROW" : null;
    case "FAILED": return local === "FUNDING_REQUESTED" ? "FUNDING_FAILED" : null;
    case "RELEASED": return "RELEASED";
    case "REFUNDED": return "REFUNDED";
    case "SPLIT": return "PARTIALLY_RELEASED";
  }
}

/**
 * Brings a funding in line with the provider's authoritative status. Safe to call any number of
 * times and in any order: duplicate and out-of-order events end in the same state, and every
 * ledger effect has a fixed key. An amount or currency mismatch changes nothing except to record
 * the reported money in SUSPENSE for Finance review.
 */
export async function syncFunding(fundingId: string, options: { providerEventId?: string } = {}): Promise<{ outcome: SyncOutcome; status: FundingStatus }> {
  const before = await db.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
  if (!before.providerReference) return { outcome: "NO_REFERENCE", status: before.status };
  const reported = await getEscrowProvider(before.provider).getStatus(before.providerReference);
  const expectedHeld = heldMinor(before);
  const movedMoney = reported.state !== "PENDING" && reported.state !== "FAILED"; // PROCESSING still holds the secured money
  const mismatch = reported.assetCode !== before.assetCode
    || (movedMoney && reported.securedMinor !== expectedHeld)
    || (["RELEASED", "REFUNDED", "SPLIT"].includes(reported.state) && reported.releasedMinor + reported.refundedMinor !== before.milestoneAmountMinor);
  if (mismatch) {
    const eventKey = options.providerEventId ?? `sync-${reported.state}-${reported.securedMinor}`;
    await db.$transaction(async (tx) => {
      for (const journal of suspenseEntries(factsOf(before), reported.securedMinor, eventKey, new Date())) await postJournalInTx(tx, journal);
      await tx.milestoneFunding.update({ where: { id: before.id }, data: { holdReason: "PROVIDER_AMOUNT_MISMATCH" } });
      await tx.auditLog.create({ data: { action: "FUNDING_PROVIDER_MISMATCH", entityType: "MilestoneFunding", entityId: before.id, metadata: { reportedState: reported.state, reportedAsset: reported.assetCode, reportedSecuredMinor: reported.securedMinor.toString(), expectedSecuredMinor: expectedHeld.toString() } } });
    });
    return { outcome: "MISMATCH", status: before.status };
  }
  const target = targetFor(before.status, reported.state);
  if (!target || target === before.status) return { outcome: "UNCHANGED", status: before.status };
  const path = pathTo(before.model, before.status, target);
  if (!path) {
    await db.auditLog.create({ data: { action: "FUNDING_PROVIDER_STATE_UNREACHABLE", entityType: "MilestoneFunding", entityId: before.id, metadata: { local: before.status, reported: reported.state } } });
    return { outcome: "UNREACHABLE", status: before.status };
  }
  const after = await db.$transaction(async (tx) => {
    let current = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    if (current.version !== before.version) throw new FundingConflictError();
    for (const step of path) {
      const patch: Prisma.MilestoneFundingUpdateManyMutationInput = {};
      if (step === "FUNDED_IN_ESCROW") patch.fundedMinor = reported.securedMinor;
      if (step === "RELEASED") Object.assign(patch, { releasedMinor: current.milestoneAmountMinor, feeRecognisedMinor: current.platformFeeMinor, holdReason: null });
      if (step === "REFUNDED") Object.assign(patch, { refundedMinor: current.milestoneAmountMinor, feeReversedMinor: current.platformFeeMinor, holdReason: null });
      if (step === "PARTIALLY_RELEASED") {
        const share = feeShare(factsOf(current), reported.releasedMinor);
        Object.assign(patch, { releasedMinor: reported.releasedMinor, refundedMinor: reported.refundedMinor, feeRecognisedMinor: share.fee, feeReversedMinor: share.feeReversed, holdReason: null });
      }
      current = await move(tx, current, step, { reason: `Provider reports ${reported.state}.`, providerEventId: options.providerEventId ?? null, patch, metadata: { providerState: reported.state } });
    }
    return current;
  });
  return { outcome: "ADVANCED", status: after.status };
}

async function fundingForMilestone(tx: Tx, milestoneId: string) {
  return tx.milestoneFunding.findUnique({ where: { milestoneId } });
}

export type InstructionOutcome = { outcome: "NONE" | "QUEUED" | "HELD" | "NOT_FUNDED" | "DUE" | "ALREADY"; fundingId?: string; outboxKey?: string };

/**
 * Milestone approved. Escrow: instruct release, unless the professional's verification or bank
 * account does not allow receiving it (then held, DR-002 decisions 7 and 13). Fallback: the
 * milestone becomes due. Call inside the approval transaction; kick the outbox afterwards.
 */
export async function onMilestoneApproved(tx: Tx, milestoneId: string, actorId: string): Promise<InstructionOutcome> {
  const funding = await fundingForMilestone(tx, milestoneId);
  if (!funding) return { outcome: "NONE" };
  if (funding.model === "PAY_AFTER_APPROVAL") {
    if (funding.status !== "NOT_FUNDED") return { outcome: "ALREADY", fundingId: funding.id };
    await move(tx, funding, "DUE", { reason: "Milestone approved; payment is due.", actorId });
    return { outcome: "DUE", fundingId: funding.id };
  }
  if (["RELEASE_REQUESTED", "RELEASED", "PARTIALLY_RELEASED", "ON_HOLD_DISPUTE", "SPLIT_REQUESTED"].includes(funding.status)) return { outcome: "ALREADY", fundingId: funding.id };
  if (funding.status !== "FUNDED_IN_ESCROW") return { outcome: "NOT_FUNDED", fundingId: funding.id };
  const permission = financialPermission("RECEIVE_RELEASE", await verificationFor(tx, { userId: funding.recipientUserId }));
  if (permission !== "ALLOWED") {
    await tx.milestoneFunding.update({ where: { id: funding.id }, data: { holdReason: "RECIPIENT_VERIFICATION" } });
    await tx.auditLog.create({ data: { actorId, action: "FUNDING_RELEASE_HELD", entityType: "MilestoneFunding", entityId: funding.id, metadata: { reason: "The professional's verification or bank account does not allow receiving funds yet." } } });
    return { outcome: "HELD", fundingId: funding.id };
  }
  await move(tx, funding, "RELEASE_REQUESTED", { reason: "Milestone approved by the business.", actorId, patch: { holdReason: null } });
  const outboxKey = `${ESCROW_OUTBOX.release}:${funding.id}`;
  await enqueue(tx, { type: ESCROW_OUTBOX.release, idempotencyKey: outboxKey, payload: { fundingId: funding.id } });
  return { outcome: "QUEUED", fundingId: funding.id, outboxKey };
}

/**
 * A dispute was opened on the milestone. Escrow: the funds stay held and the provider (or an
 * independent adjudicator) is told; Kintovo does not decide (DR-002 decision 12). Fallback: no
 * payment request is sent while the dispute is open (audit issue 3).
 */
export async function onMilestoneDisputed(tx: Tx, milestoneId: string, actorId: string): Promise<InstructionOutcome> {
  const funding = await fundingForMilestone(tx, milestoneId);
  if (!funding) return { outcome: "NONE" };
  if (funding.model === "THIRD_PARTY_ESCROW") {
    if (funding.status !== "FUNDED_IN_ESCROW") return { outcome: "ALREADY", fundingId: funding.id };
    await move(tx, funding, "ON_HOLD_DISPUTE", { reason: "Dispute opened; funds stay with the escrow provider until it decides.", actorId });
    const outboxKey = `${ESCROW_OUTBOX.dispute}:${funding.id}`;
    await enqueue(tx, { type: ESCROW_OUTBOX.dispute, idempotencyKey: outboxKey, payload: { fundingId: funding.id } });
    return { outcome: "QUEUED", fundingId: funding.id, outboxKey };
  }
  if (!["NOT_FUNDED", "DUE", "PAYMENT_FAILED"].includes(funding.status)) return { outcome: "ALREADY", fundingId: funding.id };
  await move(tx, funding, "ON_HOLD_DISPUTE", { reason: "Dispute opened; no payment request is sent until it is resolved.", actorId });
  return { outcome: "QUEUED", fundingId: funding.id };
}

/**
 * Both parties accepted a partial settlement of `settledMinor`. Escrow: instruct the provider to
 * release that part and refund the rest. Fallback: the amount due is recalculated on the settled
 * amount (fee on the settled amount, DR-001 §3) and becomes due.
 */
export async function onPartialSettlement(tx: Tx, milestoneId: string, settledMinor: bigint, actorId: string): Promise<InstructionOutcome> {
  const funding = await fundingForMilestone(tx, milestoneId);
  if (!funding) return { outcome: "NONE" };
  if (settledMinor <= BigInt(0) || settledMinor > funding.milestoneAmountMinor) throw new MoneyError("The settled amount must be positive and no more than the milestone amount.");
  if (funding.model === "THIRD_PARTY_ESCROW") {
    if (!["FUNDED_IN_ESCROW", "ON_HOLD_DISPUTE"].includes(funding.status)) return { outcome: funding.status === "NOT_FUNDED" || funding.status === "FUNDING_REQUESTED" ? "NOT_FUNDED" : "ALREADY", fundingId: funding.id };
    await move(tx, funding, "SPLIT_REQUESTED", { reason: "Partial settlement accepted by both parties.", actorId, metadata: { settledMinor: settledMinor.toString() } });
    const outboxKey = `${ESCROW_OUTBOX.split}:${funding.id}`;
    await enqueue(tx, { type: ESCROW_OUTBOX.split, idempotencyKey: outboxKey, payload: { fundingId: funding.id, releaseMinor: settledMinor.toString() } });
    return { outcome: "QUEUED", fundingId: funding.id, outboxKey };
  }
  if (!["NOT_FUNDED", "ON_HOLD_DISPUTE"].includes(funding.status)) return { outcome: "ALREADY", fundingId: funding.id };
  const charge = calculateMilestoneCharge({ milestoneMinor: settledMinor, assetCode: funding.assetCode, rate: { bps: funding.platformFeeBps ?? 0, minMinor: null, maxMinor: null }, vatBps: await vatOnFeeBps(tx) });
  await move(tx, funding, "DUE", { reason: "Partial settlement accepted; the settled amount is due.", actorId, patch: { milestoneAmountMinor: charge.milestoneMinor, platformFeeMinor: charge.platformFeeMinor, vatMinor: charge.vatOnFeeMinor, totalDueMinor: charge.totalDueMinor + funding.businessChargesMinor } });
  return { outcome: "DUE", fundingId: funding.id };
}

/** Escrow refund before release (for example the professional never started). */
export async function requestRefund(fundingId: string, actorId: string, reason: string): Promise<InstructionOutcome> {
  return db.$transaction(async (tx) => {
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    if (funding.model !== "THIRD_PARTY_ESCROW" || funding.status !== "FUNDED_IN_ESCROW") return { outcome: "ALREADY" as const, fundingId };
    await move(tx, funding, "REFUND_REQUESTED", { reason, actorId });
    const outboxKey = `${ESCROW_OUTBOX.refund}:${funding.id}`;
    await enqueue(tx, { type: ESCROW_OUTBOX.refund, idempotencyKey: outboxKey, payload: { fundingId: funding.id } });
    return { outcome: "QUEUED" as const, fundingId, outboxKey };
  });
}

/**
 * Pay-after-approval fallback events from a processor (Stage 5B wires a real one). Each event id
 * is applied once.
 */
export async function applyFallbackEvent(fundingId: string, event: "PAYMENT_INITIATED" | "COLLECTED" | "PAYMENT_FAILED" | "PAID_TO_PROFESSIONAL" | "CHARGED_BACK", eventId: string, amountMinor?: bigint) {
  return db.$transaction(async (tx) => {
    const funding = await tx.milestoneFunding.findUniqueOrThrow({ where: { id: fundingId } });
    if (funding.model !== "PAY_AFTER_APPROVAL") throw new Error("Not a pay-after-approval funding.");
    if (await tx.milestoneFundingEvent.findFirst({ where: { fundingId, providerEventId: eventId } })) return funding;
    const updated = await move(tx, funding, event, { reason: `Processor reports ${event}.`, providerEventId: eventId, patch: event === "COLLECTED" ? { fundedMinor: funding.totalDueMinor - funding.businessChargesMinor, feeRecognisedMinor: funding.platformFeeMinor } : event === "PAID_TO_PROFESSIONAL" ? { releasedMinor: funding.milestoneAmountMinor } : undefined });
    if (event === "CHARGED_BACK") for (const journal of chargebackEntries(factsOf(funding), amountMinor ?? funding.totalDueMinor - funding.businessChargesMinor, eventId, new Date())) await postJournalInTx(tx, journal);
    return updated;
  });
}
