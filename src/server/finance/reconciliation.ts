import { db } from "@/server/db";
import { accountBalance } from "@/server/ledger";
import { getEscrowProvider } from "@/server/finance/escrow-provider";
import { TERMINAL } from "@/server/finance/funding-state";

/**
 * Funding reconciliation (Stage 5A foundation). Compares, for each funding:
 * - local status against the provider's reported state;
 * - the amount the provider says it secured against the expected milestone + fee + VAT;
 * - the escrow memorandum balance in the ledger against what should still be held;
 * - recognised plus reversed fee against the fee;
 * and records every difference as a ReconciliationItem. It never changes a funding.
 * It also lists rows whose exact `amountMinor` could not be backfilled (unsupported currency).
 */
const HOLDING = ["FUNDED_IN_ESCROW", "ON_HOLD_DISPUTE", "RELEASE_REQUESTED", "REFUND_REQUESTED", "SPLIT_REQUESTED"];

const expectedState: Record<string, string[]> = {
  FUNDING_REQUESTED: ["PENDING", "FUNDED", "FAILED"],
  FUNDING_FAILED: ["FAILED", "PENDING", "FUNDED"],
  FUNDED_IN_ESCROW: ["FUNDED"],
  ON_HOLD_DISPUTE: ["FUNDED"],
  RELEASE_REQUESTED: ["FUNDED", "RELEASED"],
  REFUND_REQUESTED: ["FUNDED", "REFUNDED"],
  SPLIT_REQUESTED: ["FUNDED", "SPLIT"],
  RELEASED: ["RELEASED"],
  REFUNDED: ["REFUNDED"],
  PARTIALLY_RELEASED: ["SPLIT"],
};

type Item = { kind: string; reference: string; detail: string; expected?: string; actual?: string };

export async function reconcileFundings(options: { limit?: number } = {}) {
  const run = await db.reconciliationRun.create({ data: { scope: "MILESTONE_FUNDING" } });
  const items: Item[] = [];
  const fundings = await db.milestoneFunding.findMany({ where: { model: "THIRD_PARTY_ESCROW", providerReference: { not: null } }, orderBy: { createdAt: "asc" }, take: options.limit ?? 500 });
  for (const funding of fundings) {
    const held = funding.milestoneAmountMinor + funding.platformFeeMinor + funding.vatMinor;
    try {
      const reported = await getEscrowProvider(funding.provider).getStatus(funding.providerReference!);
      const accepted = expectedState[funding.status];
      if (accepted && !accepted.includes(reported.state)) items.push({ kind: "STATUS_MISMATCH", reference: funding.reference, detail: `Funding ${funding.id} is ${funding.status} but the provider reports ${reported.state}.`, expected: accepted.join("|"), actual: reported.state });
      if (reported.state !== "PENDING" && reported.state !== "FAILED" && reported.securedMinor !== held) items.push({ kind: "AMOUNT_MISMATCH", reference: funding.reference, detail: `Funding ${funding.id}: provider secured a different amount.`, expected: held.toString(), actual: reported.securedMinor.toString() });
      if (reported.assetCode !== funding.assetCode) items.push({ kind: "ASSET_MISMATCH", reference: funding.reference, detail: `Funding ${funding.id}: provider reports a different currency.`, expected: funding.assetCode, actual: reported.assetCode });
    } catch (error) {
      items.push({ kind: "PROVIDER_UNAVAILABLE", reference: funding.reference, detail: `Funding ${funding.id}: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}` });
    }
    const memo = await accountBalance({ type: "FUNDING", id: funding.id }, "ESCROW_HELD", funding.assetCode);
    const expectedMemo = HOLDING.includes(funding.status) ? held : BigInt(0);
    if (memo !== expectedMemo) items.push({ kind: "LEDGER_MISMATCH", reference: funding.reference, detail: `Funding ${funding.id}: escrow memorandum balance differs from what should be held.`, expected: expectedMemo.toString(), actual: memo.toString() });
    if (TERMINAL.includes(funding.status) && funding.feeRecognisedMinor + funding.feeReversedMinor !== funding.platformFeeMinor) items.push({ kind: "FEE_MISMATCH", reference: funding.reference, detail: `Funding ${funding.id}: recognised and reversed fee do not add up to the fee.`, expected: funding.platformFeeMinor.toString(), actual: (funding.feeRecognisedMinor + funding.feeReversedMinor).toString() });
  }
  const unconverted = await db.$queryRaw<{ table: string; id: string; currency: string }[]>`
    SELECT 'AgreementVersion' AS "table", "id", "currency" FROM "AgreementVersion" WHERE "amountMinor" IS NULL
    UNION ALL SELECT 'Milestone', "id", "currency" FROM "Milestone" WHERE "amountMinor" IS NULL
    UNION ALL SELECT 'CompensationObligation', "id", "currency" FROM "CompensationObligation" WHERE "amountMinor" IS NULL
    LIMIT 200`;
  for (const row of unconverted) items.push({ kind: "MISSING_AMOUNT_MINOR", reference: `${row.table}:${row.id}`, detail: `${row.table} ${row.id} has no exact amount (currency "${row.currency}" is not a supported asset).` });
  if (items.length) await db.reconciliationItem.createMany({ data: items.map((item) => ({ runId: run.id, kind: item.kind, reference: item.reference, detail: item.detail, expected: item.expected ?? null, actual: item.actual ?? null })) });
  await db.reconciliationRun.update({ where: { id: run.id }, data: { checked: fundings.length, issueCount: items.length, finishedAt: new Date() } });
  return { runId: run.id, checked: fundings.length, issues: items };
}
