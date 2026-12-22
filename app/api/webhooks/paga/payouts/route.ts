import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { getPagaConfiguration, verifyPagaSha512 } from "@/server/paga";
import { confirmPagaSettlement, ngnToMinor } from "@/server/paga-payouts";

const payoutHashFields = ["referenceNumber", "transactionDate", "transactionId", "amount", "sessionId"] as const;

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

  const suppliedHash = request.headers.get("x-paga-hash") ?? "";
  const parameterNames = (request.headers.get("x-paga-hash-parameters") ?? "").split(",").map((value) => value.trim());
  if (parameterNames.length !== payoutHashFields.length + 1 || payoutHashFields.some((field, index) => parameterNames[index] !== field) || parameterNames.at(-1) !== "hashKey") {
    return NextResponse.json({ status: "INVALID" }, { status: 401 });
  }
  if (typeof body.referenceNumber !== "string" || typeof body.transactionDate !== "string" || typeof body.transactionId !== "string" || typeof body.amount !== "string" || (body.sessionId !== null && typeof body.sessionId !== "string")) {
    return NextResponse.json({ status: "INVALID" }, { status: 400 });
  }
  let config;
  try { config = getPagaConfiguration(); }
  catch { return NextResponse.json({ status: "UNAVAILABLE" }, { status: 503 }); }
  const signedValues = [body.referenceNumber, body.transactionDate, body.transactionId, body.amount, body.sessionId as string | null];
  if (!verifyPagaSha512(signedValues, config.hashKey, suppliedHash)) return NextResponse.json({ status: "INVALID" }, { status: 401 });

  const payout = await db.pagaPayout.findUnique({ where: { payoutReference: body.referenceNumber }, include: { withdrawalRequest: true } });
  if (!payout) return NextResponse.json({ status: "UNKNOWN_REFERENCE" }, { status: 404 });
  if (payout.withdrawalRequest.status === "PAID") return NextResponse.json({ status: "SUCCESS" });
  if (payout.withdrawalRequest.status === "PAYOUT_FAILED" || payout.reimbursedAt) {
    await db.pagaPayout.update({ where: { id: payout.id }, data: { failureReason: "Paga sent a settled payout callback after the withdrawal amount was reimbursed. Finance must investigate the possible duplicate disbursement." } });
    await db.auditLog.create({ data: { actorId: null, action: "PAGA_LATE_SETTLEMENT_AFTER_REIMBURSEMENT", entityType: "WithdrawalRequest", entityId: payout.withdrawalRequestId, metadata: { payoutReference: payout.payoutReference, transactionId: body.transactionId } } });
    return NextResponse.json({ status: "SUCCESS" });
  }
  if (ngnToMinor(body.amount as string | number) !== payout.amountMinor || !body.transactionId.trim()) {
    return NextResponse.json({ status: "INVALID" }, { status: 400 });
  }
  try {
    const result = await confirmPagaSettlement(payout.id, null, body.transactionId);
    if (!result.confirmed) return NextResponse.json({ status: "PENDING" }, { status: 503 });
    return NextResponse.json({ status: "SUCCESS" });
  } catch {
    return NextResponse.json({ status: "PENDING" }, { status: 503 });
  }
}
