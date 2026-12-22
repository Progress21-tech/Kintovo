"use server";

import { revalidatePath } from "next/cache";
import { actionError, issueMessage } from "@/server/action-feedback";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { createSimulatedSettlement } from "@/server/payments";
import { approvePagaWithdrawal, reconcilePagaBankTransfer, reimburseReversedPagaWithdrawal } from "@/server/paga-payouts";
import { obligationPaidByWallet } from "@/server/wallet";
import { reconcilePagaCompensationTransfer, transferApprovedMilestoneCompensation } from "@/server/paga-compensation";

async function requireFinance() {
  const user = await requireUser();
  if (!["ADMIN", "FINANCE"].includes(user.platformRole)) redirect("/workspace");
  return user;
}

export async function simulateSettlement(formData: FormData) {
  const user = await requireFinance();
  const id = z.string().min(1).safeParse(formData.get("obligationId"));
  if (!id.success) return actionError("This obligation could not be found. Refresh the page and try again.");
  const obligation = await db.compensationObligation.findUnique({ where: { id: id.data } });
  if (!obligation || !obligation.simulated || !["PENDING", "FAILED"].includes(obligation.status)) return actionError("Only simulated obligations that are pending or failed can be settled.");
  const result = createSimulatedSettlement();
  await db.$transaction(async (tx) => {
    const changed = await tx.compensationObligation.updateMany({ where: { id: obligation.id, status: { in: ["PENDING", "FAILED"] }, simulated: true }, data: { status: result.status, provider: result.provider, paidAt: result.paidAt, failureReason: null } });
    if (changed.count !== 1) return;
    await tx.ledgerEntry.create({ data: { obligationId: obligation.id, kind: "SIMULATED_SETTLEMENT", amount: obligation.amount, currency: obligation.currency, simulated: true, providerEventId: result.eventId } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "PAYMENT_SIMULATED_SETTLEMENT_RECORDED", entityType: "CompensationObligation", entityId: obligation.id, metadata: { eventId: result.eventId } } });
  });
  revalidatePath("/workspace/operations/finance"); revalidatePath("/workspace/payments");
}

export async function simulateFailure(formData: FormData) {
  const user = await requireFinance();
  const input = z.object({ obligationId: z.string().min(1), reason: z.string().trim().min(4).max(300) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Add a failure reason."));
  const obligation = await db.compensationObligation.findUnique({ where: { id: input.data.obligationId } });
  if (!obligation || !obligation.simulated || !["PENDING", "FAILED"].includes(obligation.status)) return actionError("Only simulated obligations that are pending or failed can be marked as failed.");
  await db.$transaction(async (tx) => {
    const changed = await tx.compensationObligation.updateMany({ where: { id: obligation.id, status: { in: ["PENDING", "FAILED"] }, simulated: true }, data: { status: "FAILED", failureReason: input.data.reason } });
    if (changed.count !== 1) return;
    await tx.ledgerEntry.create({ data: { obligationId: obligation.id, kind: "SIMULATED_FAILURE", amount: 0, currency: obligation.currency, simulated: true, providerEventId: `mock_failure_${Date.now()}` } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "PAYMENT_SIMULATED_FAILURE_RECORDED", entityType: "CompensationObligation", entityId: obligation.id } });
  });
  revalidatePath("/workspace/operations/finance"); revalidatePath("/workspace/payments");
}

export async function simulateRefund(formData: FormData) {
  const user = await requireFinance();
  const input = z.object({ obligationId: z.string().min(1), reason: z.string().trim().min(8).max(1000) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Add a refund reason."));
  const obligation = await db.compensationObligation.findUnique({ where: { id: input.data.obligationId }, include: { ledgerEntries: true } });
  if (!obligation || obligation.status !== "SIMULATED_PAID" || !obligation.simulated) return actionError("Only simulated obligations that have been paid can be refunded.");
  const settled = obligation.ledgerEntries.filter((entry) => entry.kind === "SIMULATED_SETTLEMENT").reduce((sum, entry) => sum + entry.amount, 0);
  const alreadyRefunded = obligation.ledgerEntries.filter((entry) => entry.kind === "SIMULATED_REFUND").reduce((sum, entry) => sum + entry.amount, 0);
  const refund = Math.max(0, settled - alreadyRefunded);
  if (!refund) return actionError("Nothing remains to refund on this obligation.");
  await db.$transaction(async (tx) => {
    const changed = await tx.compensationObligation.updateMany({ where: { id: obligation.id, status: "SIMULATED_PAID", simulated: true }, data: { status: "REFUNDED", failureReason: input.data.reason } });
    if (changed.count !== 1) return;
    await tx.ledgerEntry.create({ data: { obligationId: obligation.id, kind: "SIMULATED_REFUND", amount: refund, currency: obligation.currency, simulated: true, providerEventId: `mock_refund_${obligation.id}` } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "PAYMENT_SIMULATED_REFUND_RECORDED", entityType: "CompensationObligation", entityId: obligation.id, metadata: { amount: refund, reason: input.data.reason } } });
  });
  revalidatePath("/workspace/operations/finance"); revalidatePath("/workspace/payments");
}

export async function adjustObligation(formData: FormData) {
  const user = await requireFinance();
  const input = z.object({ obligationId: z.string().min(1), newAmount: z.string(), reason: z.string().trim().min(8).max(1000) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Enter the new amount and a reason."));
  const newAmount = Number(input.data.newAmount);
  if (!Number.isSafeInteger(newAmount) || newAmount < 0 || newAmount > 2_147_483_647) return actionError("Enter the new amount as a whole number of zero or more.");
  const obligation = await db.compensationObligation.findUnique({ where: { id: input.data.obligationId } });
  if (!obligation || !obligation.simulated || !["PENDING", "FAILED"].includes(obligation.status) || newAmount === obligation.amount) return actionError("Only pending or failed simulated obligations can be adjusted, and the new amount must differ from the current one.");
  const delta = newAmount - obligation.amount;
  await db.$transaction(async (tx) => {
    const changed = await tx.compensationObligation.updateMany({ where: { id: obligation.id, amount: obligation.amount, status: { in: ["PENDING", "FAILED"] }, simulated: true }, data: { amount: newAmount, failureReason: input.data.reason } });
    if (changed.count !== 1) return;
    await tx.ledgerEntry.create({ data: { obligationId: obligation.id, kind: "ADJUSTMENT", amount: delta, currency: obligation.currency, simulated: true, providerEventId: `adjust_${Date.now()}_${obligation.id}` } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "PAYMENT_OBLIGATION_ADJUSTED", entityType: "CompensationObligation", entityId: obligation.id, metadata: { delta, reason: input.data.reason } } });
  });
  revalidatePath("/workspace/operations/finance"); revalidatePath("/workspace/payments");
}

export async function reconcileLedger() {
  const user = await requireFinance();
  const obligations = await db.compensationObligation.findMany({ include: { ledgerEntries: true }, orderBy: { createdAt: "asc" }, take: 1000 });
  const exceptions = obligations.filter((item) => {
    const settled = item.ledgerEntries.filter((entry) => ["SIMULATED_SETTLEMENT", "PROVIDER_SETTLEMENT"].includes(entry.kind)).reduce((sum, entry) => sum + entry.amount, 0);
    const refunded = item.ledgerEntries.filter((entry) => ["SIMULATED_REFUND", "PROVIDER_REFUND"].includes(entry.kind)).reduce((sum, entry) => sum + entry.amount, 0);
    return settled - refunded < 0 || (item.status === "SIMULATED_PAID" && settled === 0) || (item.status === "REFUNDED" && settled <= refunded);
  });
  await db.auditLog.create({ data: { actorId: user.id, action: "PAYMENT_LEDGER_RECONCILED", entityType: "CompensationLedger", entityId: "global", metadata: { obligationsChecked: obligations.length, exceptions: exceptions.map((item) => item.reference) } } });
  revalidatePath("/workspace/operations/finance");
}

export async function reviewWithdrawalRequest(formData: FormData) {
  const user = await requireFinance();
  const input = z.object({ requestId: z.string().min(1), decision: z.enum(["APPROVED", "REJECTED"]), note: z.string().trim().min(8).max(1000) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Choose a decision and add a note."));
  const request = await db.withdrawalRequest.findUnique({ where: { id: input.data.requestId }, select: { id: true, userId: true, status: true, reviewAfter: true, amount: true, currency: true } });
  if (!request || request.status !== "PENDING_REVIEW" || request.reviewAfter > new Date()) return actionError("This withdrawal is not awaiting review, or its review period has not ended.");
  if (input.data.decision === "APPROVED") {
    try {
      await approvePagaWithdrawal({ requestId: request.id, reviewerId: user.id, note: input.data.note });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "Paga payout could not be started.";
      await db.withdrawalRequest.updateMany({ where: { id: request.id, status: "PENDING_REVIEW" }, data: { reviewNote: `Approval blocked: ${reason}` } });
    }
  } else {
    await db.$transaction(async (tx) => {
      const changed = await tx.withdrawalRequest.updateMany({ where: { id: request.id, status: "PENDING_REVIEW", reviewAfter: { lte: new Date() } }, data: { status: "REJECTED", reviewedAt: new Date(), reviewerId: user.id, reviewNote: input.data.note } });
      if (changed.count !== 1) return;
      await tx.notification.create({ data: { category: "PAYMENT", userId: request.userId, title: "Withdrawal request rejected", body: `${input.data.note} The reserved amount is available again.` } });
      await tx.auditLog.create({ data: { actorId: user.id, action: "WITHDRAWAL_REJECTED", entityType: "WithdrawalRequest", entityId: request.id, metadata: { amount: request.amount, currency: request.currency, note: input.data.note } } });
    });
  }
  revalidatePath("/workspace/operations/finance");
  revalidatePath("/workspace/earnings");
}

export async function reconcilePagaWithdrawal(formData: FormData) {
  const user = await requireFinance();
  const payoutId = z.string().min(1).safeParse(formData.get("payoutId"));
  if (!payoutId.success) return actionError("This payout could not be found. Refresh the page and try again.");
  try {
    const result = await reconcilePagaBankTransfer(payoutId.data, user.id);
    if (!result.confirmed) {
      await db.pagaPayout.update({ where: { id: payoutId.data }, data: { failureReason: result.message } });
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paga status check failed.";
    await db.pagaPayout.updateMany({ where: { id: payoutId.data }, data: { failureReason: message.slice(0, 500) } });
  }
  revalidatePath("/workspace/operations/finance");
  revalidatePath("/workspace/earnings");
}

export async function reimburseReversedWithdrawal(formData: FormData) {
  const user = await requireFinance();
  const input = z.object({ payoutId: z.string().min(1), note: z.string().trim().min(12).max(1000) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Add a note explaining the reimbursement."));
  try {
    const result = await reimburseReversedPagaWithdrawal(input.data.payoutId, user.id, input.data.note);
    await db.pagaPayout.updateMany({ where: { id: input.data.payoutId, reimbursedAt: null }, data: { failureReason: result.message } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paga reversal could not be confirmed.";
    await db.pagaPayout.updateMany({ where: { id: input.data.payoutId, reimbursedAt: null }, data: { failureReason: message.slice(0, 500) } });
  }
  revalidatePath("/workspace/operations/finance");
  revalidatePath("/workspace/earnings");
}

export async function reconcilePagaCompensation(formData: FormData) {
  await requireFinance();
  const id = z.string().min(1).safeParse(formData.get("obligationId"));
  if (!id.success) return actionError("This obligation could not be found. Refresh the page and try again.");
  const obligation = await db.compensationObligation.findUnique({ where: { id: id.data }, include: { pagaTransfer: true } });
  if (!obligation || obligation.simulated || obligation.status !== "PENDING" || obligation.currency !== "NGN") return actionError("Only pending live NGN obligations can be reconciled with Paga.");
  if (!(await obligationPaidByWallet(obligation.id))) return actionError("Wallet payment is unavailable for this obligation. Check the payment model, parties and existing funding.");
  if (obligation.pagaTransfer) await reconcilePagaCompensationTransfer(obligation.pagaTransfer.id);
  else await transferApprovedMilestoneCompensation(obligation.id);
  revalidatePath("/workspace/operations/finance");
  revalidatePath("/workspace/earnings");
}
