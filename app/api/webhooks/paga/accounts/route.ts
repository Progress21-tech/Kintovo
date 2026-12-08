import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { getPagaConfiguration, verifyPagaSha512 } from "@/server/paga";
import { enqueue, kickOutbox } from "@/server/outbox";
import { OUTBOX_TYPES, outboxKeys } from "@/server/outbox-handlers";
import { reportError } from "@/server/ops";

const fundingHashFields = ["transactionReference", "transactionDate", "amount", "accountNumber", "timestamp"] as const;

function rawJsonNumber(rawBody: string, key: string) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = rawBody.match(new RegExp(`\"${escapedKey}\"\\s*:\\s*(-?(?:0|[1-9]\\d*)(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)`));
  return match?.[1];
}

function amountToMinor(amount: unknown) {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return null;
  const minor = Math.round(amount * 100);
  if (!Number.isSafeInteger(minor) || minor <= 0) return null;
  return BigInt(minor);
}

function formattedAmountToMinor(amount: unknown) {
  if (typeof amount !== "string" || !/^\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?$|^\d+(?:\.\d{1,2})?$/.test(amount)) return null;
  const value = Number(amount.replaceAll(",", ""));
  return amountToMinor(value);
}

async function handleOperationNotification(body: Record<string, unknown>) {
  const event = body.event;
  const expectedType = event === "SUBSIDIARY_ACCOUNT_TOP_UP_COMPLETE" ? "CREDIT" : "DEBIT";
  if (![
    "SUBSIDIARY_ACCOUNT_CHARGE_COMPLETE",
    "SUBSIDIARY_ACCOUNT_TOP_UP_COMPLETE",
    "SUBSIDIARY_ACCOUNT_TRANSFER_COMPLETE",
  ].includes(String(event))) return NextResponse.json({ status: "INVALID" }, { status: 400 });
  if (body.statusCode !== "0" || body.transactionType !== expectedType || typeof body.notificationId !== "string" || typeof body.externalReferenceNumber !== "string" || typeof body.transactionDate !== "string" || typeof body.accountNumber !== "string" || typeof body.accountReference !== "string" || typeof body.hash !== "string") {
    return NextResponse.json({ status: "INVALID" }, { status: 400 });
  }
  let config;
  try { config = getPagaConfiguration(); }
  catch { return NextResponse.json({ status: "UNAVAILABLE" }, { status: 503 }); }
  if (typeof body.amount !== "string" || !verifyPagaSha512([body.externalReferenceNumber, body.transactionDate, body.amount, body.accountNumber], config.hashKey, body.hash)) {
    return NextResponse.json({ status: "INVALID" }, { status: 401 });
  }
  const amountMinor = formattedAmountToMinor(body.amount);
  if (!amountMinor) return NextResponse.json({ status: "INVALID" }, { status: 400 });
  const account = await db.pagaAccount.findFirst({ where: { accountReference: body.accountReference, accountNumber: body.accountNumber }, select: { id: true, status: true } });
  if (!account || account.status !== "ACTIVE") return NextResponse.json({ status: "UNKNOWN_ACCOUNT" }, { status: 404 });
  const payout = event === "SUBSIDIARY_ACCOUNT_CHARGE_COMPLETE"
    ? await db.pagaPayout.findUnique({ where: { chargeReference: body.externalReferenceNumber as string }, select: { id: true, accountId: true, withdrawalRequestId: true } })
    : null;
  if (payout && payout.accountId !== account.id) return NextResponse.json({ status: "PAYOUT_ACCOUNT_MISMATCH" }, { status: 409 });
  const reimbursement = event === "SUBSIDIARY_ACCOUNT_TOP_UP_COMPLETE"
    ? await db.pagaPayout.findUnique({ where: { reimbursementReference: body.externalReferenceNumber as string }, include: { withdrawalRequest: true } })
    : null;
  if (reimbursement && (reimbursement.accountId !== account.id || reimbursement.amountMinor !== amountMinor)) {
    return NextResponse.json({ status: "PAYOUT_REIMBURSEMENT_MISMATCH" }, { status: 409 });
  }
  if (reimbursement?.reimbursedAt) return NextResponse.json({ status: "SUCCESS" });
  if (reimbursement && reimbursement.withdrawalRequest.status !== "PROCESSING") return NextResponse.json({ status: "PAYOUT_REIMBURSEMENT_MISMATCH" }, { status: 409 });
  const compensationTransfer = event === "SUBSIDIARY_ACCOUNT_TRANSFER_COMPLETE"
    ? await db.pagaCompensationTransfer.findUnique({ where: { referenceNumber: body.externalReferenceNumber as string }, include: { obligation: true } })
    : null;
  if (compensationTransfer && (compensationTransfer.sourceAccountId !== account.id || compensationTransfer.amountMinor !== amountMinor)) {
    return NextResponse.json({ status: "TRANSFER_ACCOUNT_OR_AMOUNT_MISMATCH" }, { status: 409 });
  }
  const ledgerAmountMinor = event === "SUBSIDIARY_ACCOUNT_CHARGE_COMPLETE" && typeof body.totalDebitAmount === "number"
    ? amountToMinor(body.totalDebitAmount)
    : amountMinor;
  if (!ledgerAmountMinor) return NextResponse.json({ status: "INVALID_AMOUNT" }, { status: 400 });

  try {
    if (event === "SUBSIDIARY_ACCOUNT_TOP_UP_COMPLETE") {
      // A historical USD top-up may already have reached Paga. Finance reconciles it without
      // automatically crediting the local balance or altering the collection's evidence.
      const usdCollection = await db.pagaUsdCollection.findUnique({
        where: { topUpReference: body.externalReferenceNumber as string },
        select: { accountId: true },
      });
      if (usdCollection && usdCollection.accountId !== account.id) return NextResponse.json({ status: "ACCOUNT_MISMATCH" }, { status: 409 });
      if (usdCollection) return NextResponse.json({ status: "SUCCESS" });
    }
    await db.$transaction(async (tx) => {
      if (reimbursement && !reimbursement.reimbursedAt) {
        const requestChanged = await tx.withdrawalRequest.updateMany({ where: { id: reimbursement.withdrawalRequestId, status: "PROCESSING" }, data: { status: "PAYOUT_FAILED", reviewedAt: new Date(), reviewNote: "Paga confirmed the bank transfer reversal and the reimbursement is credited back to the Paga account." } });
        if (requestChanged.count !== 1) throw new Error("Withdrawal state changed before reimbursement confirmation.");
      }
      await tx.pagaAccountLedgerEntry.create({
        data: {
          accountId: account.id,
          reference: body.externalReferenceNumber as string,
          direction: expectedType,
          kind: reimbursement ? "REVERSAL" : event === "SUBSIDIARY_ACCOUNT_CHARGE_COMPLETE" ? "WITHDRAWAL_DEBIT" : "ADJUSTMENT",
          amountMinor: ledgerAmountMinor,
          currency: "NGN",
          providerTransactionId: body.externalReferenceNumber as string,
          providerEventId: body.notificationId as string,
          metadata: JSON.parse(JSON.stringify({ event, fee: body.fee ?? null, transactionDate: body.transactionDate })),
        },
      });
      await tx.pagaAccount.update({
        where: { id: account.id },
        data: {
          ...(compensationTransfer ? { lastBalanceMinor: null, lastBalanceSyncedAt: null } : expectedType === "CREDIT" ? { lastBalanceMinor: { increment: amountMinor } } : { lastBalanceMinor: { decrement: ledgerAmountMinor } }),
          ...(!compensationTransfer ? { lastBalanceSyncedAt: new Date() } : {}),
        },
      });
      if (compensationTransfer) await tx.pagaAccount.update({ where: { id: compensationTransfer.destinationAccountId }, data: { lastBalanceMinor: null, lastBalanceSyncedAt: null } });
      if (payout) await tx.pagaPayout.update({ where: { id: payout.id }, data: { chargeCompletedAt: new Date(), failureReason: null } });
      if (reimbursement && !reimbursement.reimbursedAt) {
        await tx.pagaPayout.update({ where: { id: reimbursement.id }, data: { reimbursedAt: new Date(), failureReason: null } });
        await tx.notification.create({ data: { category: "PAYMENT", userId: reimbursement.withdrawalRequest.userId, title: "Withdrawal returned to your Paga account", body: "Paga confirmed the bank payout reversal and the NGN amount has been credited back to your Kintovo Paga account." } });
        await tx.auditLog.create({ data: { actorId: reimbursement.withdrawalRequest.reviewerId, action: "PAGA_WITHDRAWAL_REIMBURSEMENT_CONFIRMED", entityType: "WithdrawalRequest", entityId: reimbursement.withdrawalRequestId, metadata: { reimbursementReference: String(body.externalReferenceNumber ?? ""), amountMinor: amountMinor.toString() } } });
      }
      if (compensationTransfer) {
        const claimed = await tx.pagaCompensationTransfer.updateMany({ where: { id: compensationTransfer.id, completedAt: null }, data: { completedAt: new Date(), providerTransactionId: body.notificationId as string, failureReason: null } });
        if (claimed.count === 1) {
          await tx.compensationObligation.update({ where: { id: compensationTransfer.obligationId }, data: { status: "PROVIDER_CONFIRMED_PAID", provider: "PAGA", simulated: false, paidAt: new Date(), failureReason: null } });
          const existing = await tx.ledgerEntry.findFirst({ where: { obligationId: compensationTransfer.obligationId, kind: "PROVIDER_SETTLEMENT" }, select: { id: true } });
          if (!existing) await tx.ledgerEntry.create({ data: { obligationId: compensationTransfer.obligationId, kind: "PROVIDER_SETTLEMENT", amount: compensationTransfer.obligation.amount, currency: compensationTransfer.obligation.currency, simulated: false, providerEventId: body.notificationId as string } });
          if (compensationTransfer.obligation.recipientId) await tx.notification.create({ data: { category: "PAYMENT", userId: compensationTransfer.obligation.recipientId, title: "Compensation received", body: "Paga confirmed the NGN transfer to your Kintovo Paga account." } });
        }
      }
    });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) {
      await reportError("paga_account_operation_callback_failed", error, { accountId: account.id });
      return NextResponse.json({ status: "RETRY" }, { status: 500 });
    }
  }
  if (payout) {
    // Queued so a failed or interrupted start is retried; the payout is claimed before it is
    // sent (payoutStartedAt), so a retry can never submit a second bank transfer.
    await enqueue(db, { type: OUTBOX_TYPES.pagaStartPayout, idempotencyKey: outboxKeys.startPayout(payout.id), payload: { payoutId: payout.id } });
    kickOutbox(outboxKeys.startPayout(payout.id));
  }
  return NextResponse.json({ status: "SUCCESS" });
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > 32_000) return NextResponse.json({ status: "INVALID" }, { status: 413 });

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid body");
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ status: "INVALID" }, { status: 400 });
  }

  if (typeof body.event === "string") return handleOperationNotification(body);

  const suppliedHash = request.headers.get("x-paga-hash-v3") ?? "";
  const parameterHeader = request.headers.get("x-paga-hash-v3-parameters") ?? "";
  const parameterNames = parameterHeader.split(",").map((value) => value.trim());
  if (parameterNames.length !== fundingHashFields.length || parameterNames.some((value, index) => value !== fundingHashFields[index])) {
    return NextResponse.json({ status: "INVALID" }, { status: 401 });
  }

  const transactionDate = body.transactionDate;
  const accountNumber = body.accountNumber;
  const timestamp = body.timestamp;
  const amountLexeme = rawJsonNumber(rawBody, "amount");
  const transactionReference = body.transactionReference;
  if ((transactionReference !== null && typeof transactionReference !== "string") || typeof transactionDate !== "string" || typeof accountNumber !== "string" || typeof timestamp !== "string" || !amountLexeme) {
    return NextResponse.json({ status: "INVALID" }, { status: 400 });
  }

  let config;
  try { config = getPagaConfiguration(); }
  catch { return NextResponse.json({ status: "UNAVAILABLE" }, { status: 503 }); }
  if (!verifyPagaSha512([transactionReference, transactionDate, amountLexeme, accountNumber, timestamp], config.hashKey, suppliedHash)) {
    return NextResponse.json({ status: "INVALID" }, { status: 401 });
  }
  if (body.statusCode !== "0" || typeof body.fundingTransactionReference !== "string" || !body.fundingTransactionReference.trim()) {
    return NextResponse.json({ status: "SUCCESS" });
  }
  const amountMinor = amountToMinor(body.amount);
  if (!amountMinor) return NextResponse.json({ status: "INVALID" }, { status: 400 });

  const account = await db.pagaAccount.findUnique({ where: { accountNumber }, select: { id: true, status: true, currency: true } });
  if (!account || account.status !== "ACTIVE" || account.currency !== "NGN") {
    return NextResponse.json({ status: "UNKNOWN_ACCOUNT" }, { status: 404 });
  }

  try {
    await db.$transaction(async (tx) => {
      await tx.pagaAccountLedgerEntry.create({
        data: {
          accountId: account.id,
          reference: body.fundingTransactionReference as string,
          direction: "CREDIT",
          kind: "PROVIDER_FUNDING",
          amountMinor,
          currency: "NGN",
          providerTransactionId: body.fundingTransactionReference as string,
          providerEventId: typeof transactionReference === "string" ? transactionReference : null,
          metadata: JSON.parse(JSON.stringify({ fundingPaymentReference: body.fundingPaymentReference ?? null, payerDetails: body.payerDetails ?? null, narration: body.narration ?? null })),
        },
      });
      await tx.pagaAccount.update({ where: { id: account.id }, data: { lastBalanceMinor: { increment: amountMinor }, lastBalanceSyncedAt: new Date() } });
    });
  } catch (error) {
    // Paga retries with the same transaction reference. A unique conflict means
    // this signed notification was already applied; acknowledge it idempotently.
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) {
      await reportError("paga_account_funding_callback_failed", error, { accountId: account.id });
      return NextResponse.json({ status: "RETRY" }, { status: 500 });
    }
  }
  return NextResponse.json({ status: "SUCCESS" });
}
