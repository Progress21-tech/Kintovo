import { db } from "@/server/db";
import { KNOWN_ASSETS, accountBalance, postJournal, toMinor, type LedgerOwner, type PostingLine } from "@/server/ledger";

/**
 * Shadow-mode projection (ADR-007): builds ledger entries from records the application already
 * writes, without changing any payment flow. Every entry has a stable key derived from its
 * source record, so the projector can run any number of times. Run daily by the outbox job.
 *
 * Projection rules (amounts in minor units):
 * 1. Live compensation obligation recognised ("obligation:<id>"):
 *      payer COMPENSATION_EXPENSE +a / payer COMPENSATION_PAYABLE -a
 *
 * Settlement entries posted by the retired wallet provider ("obligation-settled:<id>") stay in
 * the ledger as history; no new ones are created.
 */

const BATCH = 500;

function payerOf(obligation: { createdById: string | null; project: { organisationId: string } | null; campaignCreator: { campaign: { organisationId: string | null } } | null; attribution: { campaignCreator: { campaign: { organisationId: string | null } } } | null }): LedgerOwner | null {
  const organisationId = obligation.project?.organisationId ?? obligation.campaignCreator?.campaign.organisationId ?? obligation.attribution?.campaignCreator.campaign.organisationId;
  if (organisationId) return { type: "ORGANISATION", id: organisationId };
  return obligation.createdById ? { type: "USER", id: obligation.createdById } : null;
}

async function missingKeys(keys: string[]) {
  if (!keys.length) return new Set<string>();
  const existing = await db.journalEntry.findMany({ where: { idempotencyKey: { in: keys } }, select: { idempotencyKey: true } });
  const have = new Set(existing.map((row) => row.idempotencyKey));
  return new Set(keys.filter((key) => !have.has(key)));
}

export async function projectLedger() {
  const result = { posted: 0, skipped: [] as string[] };
  const skip = (reason: string) => { if (result.skipped.length < 50) result.skipped.push(reason); };

  // Rule 1: live obligations, in pages so every record is reached however many exist.
  for (let cursor = ""; ;) {
  const obligations = await db.compensationObligation.findMany({
    where: { simulated: false, id: { gt: cursor } },
    orderBy: { id: "asc" }, take: BATCH,
    select: {
      id: true, amount: true, currency: true, createdAt: true, recipientId: true, createdById: true,
      project: { select: { organisationId: true } },
      campaignCreator: { select: { campaign: { select: { organisationId: true } } } },
      attribution: { select: { campaignCreator: { select: { campaign: { select: { organisationId: true } } } } } },
    },
  });
  const wanted = await missingKeys(obligations.map((item) => `obligation:${item.id}`));
  for (const obligation of obligations) {
    if (!KNOWN_ASSETS[obligation.currency]) { skip(`obligation ${obligation.id}: unknown currency ${obligation.currency}`); continue; }
    const payer = payerOf(obligation);
    if (!payer) { skip(`obligation ${obligation.id}: no payer`); continue; }
    const amount = toMinor(obligation.amount, obligation.currency);
    if (amount <= BigInt(0)) continue;
    if (wanted.has(`obligation:${obligation.id}`)) {
      const lines: PostingLine[] = [
        { owner: payer, purpose: "COMPENSATION_EXPENSE", asset: obligation.currency, amountMinor: amount },
        { owner: payer, purpose: "COMPENSATION_PAYABLE", asset: obligation.currency, amountMinor: -amount },
      ];
      if (await postJournal({ type: "COMPENSATION_RECOGNISED", key: `obligation:${obligation.id}`, sourceType: "CompensationObligation", sourceId: obligation.id, occurredAt: obligation.createdAt, lines })) result.posted += 1;
    }
  }
  if (obligations.length < BATCH) break;
  cursor = obligations[obligations.length - 1].id;
  }

  return result;
}

export type ReconciliationIssue = { kind: "UNBALANCED_ENTRY" | "PAYABLE_MISMATCH"; detail: string };

/**
 * Compares the shadow ledger with the authoritative records. Any issue means either a
 * projection rule is incomplete or the source records disagree; Finance should look before
 * the ledger is ever made authoritative.
 */
export async function reconcileLedger() {
  const issues: ReconciliationIssue[] = [];
  const unbalanced = await db.$queryRaw<{ journalEntryId: string; assetCode: string; total: bigint }[]>`
    SELECT "journalEntryId", "assetCode", SUM("amountMinor") AS total FROM "LedgerPosting"
    GROUP BY "journalEntryId", "assetCode" HAVING SUM("amountMinor") <> 0 LIMIT 20`;
  for (const row of unbalanced) issues.push({ kind: "UNBALANCED_ENTRY", detail: `Journal entry ${row.journalEntryId} is off by ${row.total} ${row.assetCode}.` });

  // Outstanding payables: recognised live obligations without a posted settlement entry.
  const settledKeys = new Set((await db.journalEntry.findMany({ where: { idempotencyKey: { startsWith: "obligation-settled:" } }, select: { idempotencyKey: true }, take: 5000 })).map((row) => row.idempotencyKey.slice("obligation-settled:".length)));
  const open = (await db.compensationObligation.findMany({
    where: { simulated: false },
    take: 5000,
    select: { id: true, amount: true, currency: true, createdById: true, project: { select: { organisationId: true } }, campaignCreator: { select: { campaign: { select: { organisationId: true } } } }, attribution: { select: { campaignCreator: { select: { campaign: { select: { organisationId: true } } } } } } },
  })).filter((item) => !settledKeys.has(item.id));
  const expected = new Map<string, { owner: LedgerOwner; asset: string; amount: bigint }>();
  for (const item of open) {
    const owner = payerOf(item);
    if (!owner || !KNOWN_ASSETS[item.currency]) continue;
    const key = `${owner.type}:${owner.id}:${item.currency}`;
    const current = expected.get(key) ?? { owner, asset: item.currency, amount: BigInt(0) };
    current.amount += toMinor(item.amount, item.currency);
    expected.set(key, current);
  }
  const payableAccounts = await db.ledgerAccount.findMany({ where: { purpose: "COMPENSATION_PAYABLE" }, select: { ownerType: true, ownerId: true, assetCode: true } });
  for (const account of payableAccounts) {
    const key = `${account.ownerType}:${account.ownerId}:${account.assetCode}`;
    if (!expected.has(key)) expected.set(key, { owner: { type: account.ownerType as LedgerOwner["type"], id: account.ownerId }, asset: account.assetCode, amount: BigInt(0) });
  }
  for (const item of expected.values()) {
    const owed = -(await accountBalance(item.owner, "COMPENSATION_PAYABLE", item.asset)); // credit balance
    if (owed !== item.amount) issues.push({ kind: "PAYABLE_MISMATCH", detail: `${item.owner.type} ${item.owner.id}: ledger shows ${owed} ${item.asset} owed, open obligations total ${item.amount}.` });
  }

  return { issues, checkedPayables: expected.size };
}
