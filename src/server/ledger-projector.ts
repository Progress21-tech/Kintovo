import { db } from "@/server/db";
import { KNOWN_ASSETS, LedgerError, accountBalance, postJournal, toMinor, type LedgerOwner, type PostingLine } from "@/server/ledger";

/**
 * Shadow-mode projection (ADR-007): builds ledger entries from records the application already
 * writes, without changing any payment flow. Every entry has a stable key derived from its
 * source record, so the projector can run any number of times. Run daily by the outbox job.
 *
 * Projection rules (amounts in minor units):
 * 1. Live compensation obligation recognised ("obligation:<id>"):
 *      payer COMPENSATION_EXPENSE +a / payer COMPENSATION_PAYABLE -a
 * 2. Obligation settled by a confirmed Paga transfer ("obligation-settled:<id>"):
 *      payer COMPENSATION_PAYABLE +a / payer PAGA_WALLET -a
 *      recipient PAGA_WALLET +a / recipient COMPENSATION_INCOME -a
 * 3. Paga wallet movement reported by Paga ("paga-entry:<id>"), except the source-side record of
 *    a compensation transfer (already covered by rule 2):
 *      credit: owner PAGA_WALLET +a / owner <counter> -a;  debit: the reverse
 *      counter = EXTERNAL_FUNDING (funding, USD collection), BANK_WITHDRAWALS (withdrawal,
 *      reversal) or PROVIDER_ADJUSTMENT (anything else).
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

  // Rules 1 and 2: live obligations, in pages so every record is reached however many exist.
  for (let cursor = ""; ;) {
  const obligations = await db.compensationObligation.findMany({
    where: { simulated: false, id: { gt: cursor } },
    orderBy: { id: "asc" }, take: BATCH,
    select: {
      id: true, amount: true, currency: true, createdAt: true, recipientId: true, createdById: true,
      project: { select: { organisationId: true } },
      campaignCreator: { select: { campaign: { select: { organisationId: true } } } },
      attribution: { select: { campaignCreator: { select: { campaign: { select: { organisationId: true } } } } } },
      pagaTransfer: { select: { amountMinor: true, completedAt: true } },
    },
  });
  const wanted = await missingKeys(obligations.flatMap((item) => [`obligation:${item.id}`, `obligation-settled:${item.id}`]));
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
    const transfer = obligation.pagaTransfer;
    if (transfer?.completedAt && wanted.has(`obligation-settled:${obligation.id}`)) {
      if (!obligation.recipientId) { skip(`obligation ${obligation.id}: settled without a recipient`); continue; }
      const recipient: LedgerOwner = { type: "USER", id: obligation.recipientId };
      const settled = transfer.amountMinor;
      const lines: PostingLine[] = [
        { owner: payer, purpose: "COMPENSATION_PAYABLE", asset: "NGN", amountMinor: settled },
        { owner: payer, purpose: "PAGA_WALLET", asset: "NGN", amountMinor: -settled },
        { owner: recipient, purpose: "PAGA_WALLET", asset: "NGN", amountMinor: settled },
        { owner: recipient, purpose: "COMPENSATION_INCOME", asset: "NGN", amountMinor: -settled },
      ];
      if (await postJournal({ type: "COMPENSATION_SETTLED_PAGA", key: `obligation-settled:${obligation.id}`, sourceType: "CompensationObligation", sourceId: obligation.id, occurredAt: transfer.completedAt, lines })) result.posted += 1;
    }
  }
  if (obligations.length < BATCH) break;
  cursor = obligations[obligations.length - 1].id;
  }

  // Rule 3: Paga wallet movements, in pages.
  for (let cursor = ""; ;) {
  const entries = await db.pagaAccountLedgerEntry.findMany({
    where: { id: { gt: cursor } },
    orderBy: { id: "asc" }, take: BATCH,
    select: { id: true, reference: true, direction: true, kind: true, amountMinor: true, currency: true, createdAt: true, account: { select: { userId: true, organisationId: true } } },
  });
  const transferRefs = new Set((await db.pagaCompensationTransfer.findMany({ where: { referenceNumber: { in: entries.map((entry) => entry.reference) } }, select: { referenceNumber: true } })).map((row) => row.referenceNumber));
  const wantedEntries = await missingKeys(entries.map((entry) => `paga-entry:${entry.id}`));
  for (const entry of entries) {
    if (!wantedEntries.has(`paga-entry:${entry.id}`) || transferRefs.has(entry.reference)) continue;
    const owner: LedgerOwner | null = entry.account.organisationId ? { type: "ORGANISATION", id: entry.account.organisationId } : entry.account.userId ? { type: "USER", id: entry.account.userId } : null;
    if (!owner) { skip(`paga entry ${entry.id}: account has no owner`); continue; }
    if (!KNOWN_ASSETS[entry.currency] || entry.amountMinor <= BigInt(0)) { skip(`paga entry ${entry.id}: unusable amount or currency`); continue; }
    const counter = entry.kind === "PROVIDER_FUNDING" || entry.kind === "USD_COLLECTION_CREDIT" ? "EXTERNAL_FUNDING" : entry.kind === "WITHDRAWAL_DEBIT" || entry.kind === "REVERSAL" ? "BANK_WITHDRAWALS" : "PROVIDER_ADJUSTMENT";
    const signed = entry.direction === "CREDIT" ? entry.amountMinor : -entry.amountMinor;
    try {
      const lines: PostingLine[] = [
        { owner, purpose: "PAGA_WALLET", asset: entry.currency, amountMinor: signed },
        { owner, purpose: counter, asset: entry.currency, amountMinor: -signed },
      ];
      if (await postJournal({ type: `PAGA_${entry.direction}_${entry.kind}`, key: `paga-entry:${entry.id}`, sourceType: "PagaAccountLedgerEntry", sourceId: entry.id, occurredAt: entry.createdAt, lines })) result.posted += 1;
    } catch (error) {
      if (error instanceof LedgerError) skip(`paga entry ${entry.id}: ${error.message}`); else throw error;
    }
  }
  if (entries.length < BATCH) break;
  cursor = entries[entries.length - 1].id;
  }
  return result;
}

export type ReconciliationIssue = { kind: "UNBALANCED_ENTRY" | "PAYABLE_MISMATCH" | "WALLET_MISMATCH"; detail: string };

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

  // Outstanding payables: recognised live obligations not yet settled through Paga.
  const open = await db.compensationObligation.findMany({
    where: { simulated: false, OR: [{ pagaTransfer: null }, { pagaTransfer: { completedAt: null } }] },
    take: 5000,
    select: { amount: true, currency: true, createdById: true, project: { select: { organisationId: true } }, campaignCreator: { select: { campaign: { select: { organisationId: true } } } }, attribution: { select: { campaignCreator: { select: { campaign: { select: { organisationId: true } } } } } } },
  });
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

  // Wallets: compare with the balance Paga last reported, where one is recorded.
  const wallets = await db.pagaAccount.findMany({ where: { lastBalanceMinor: { not: null }, lastBalanceSyncedAt: { not: null } }, take: 1000, select: { id: true, currency: true, lastBalanceMinor: true, userId: true, organisationId: true } });
  for (const wallet of wallets) {
    const owner: LedgerOwner | null = wallet.organisationId ? { type: "ORGANISATION", id: wallet.organisationId } : wallet.userId ? { type: "USER", id: wallet.userId } : null;
    if (!owner) continue;
    const balance = await accountBalance(owner, "PAGA_WALLET", wallet.currency);
    if (balance !== wallet.lastBalanceMinor) issues.push({ kind: "WALLET_MISMATCH", detail: `Paga account ${wallet.id}: ledger ${balance}, Paga last reported ${wallet.lastBalanceMinor} (${wallet.currency} minor units).` });
  }
  return { issues, checkedPayables: expected.size, checkedWallets: wallets.length };
}
