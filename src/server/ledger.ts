import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { ASSETS } from "@/server/finance/money";

/**
 * Provider-neutral, multi-asset double-entry ledger (ADR-007; payment-readiness.md §3).
 *
 * SHADOW MODE: entries are projected from existing records (src/server/ledger-projector.ts) and
 * reconciled daily. The obligation and Paga tables remain authoritative; nothing reads this
 * ledger to move money.
 *
 * Rules enforced here:
 * - amounts are signed integers in the asset's minor unit (positive = debit, negative = credit);
 * - every entry's postings sum to zero PER ASSET, so USD and USDT can never offset each other;
 * - an entry is written at most once per idempotency key.
 */

/** Known assets. A digital asset needs its network before it can be used (none is approved yet). */
export const KNOWN_ASSETS: Record<string, { kind: "FIAT" | "DIGITAL_ASSET"; decimals: number; network?: string }> = ASSETS;

/** FUNDING owners hold memorandum accounts for money a third party holds (never a Kintovo asset). */
export type LedgerOwner = { type: "ORGANISATION" | "USER" | "PLATFORM" | "FUNDING"; id: string };
export type PostingLine = { owner: LedgerOwner; purpose: string; asset: string; amountMinor: bigint };
export type JournalInput = { type: string; key: string; sourceType: string; sourceId: string; occurredAt: Date; lines: PostingLine[]; metadata?: Record<string, unknown> };

export class LedgerError extends Error {}

/** Checks an entry without writing it. Throws LedgerError when it is invalid. */
export function validateJournal(input: JournalInput) {
  if (input.lines.length < 2) throw new LedgerError("A journal entry needs at least two postings.");
  const totals = new Map<string, bigint>();
  for (const line of input.lines) {
    const asset = KNOWN_ASSETS[line.asset];
    if (!asset) throw new LedgerError(`Unknown asset "${line.asset}".`);
    if (asset.kind === "DIGITAL_ASSET" && !asset.network) throw new LedgerError(`${line.asset} has no approved network; digital-asset postings are not allowed yet.`);
    if (line.amountMinor === BigInt(0)) throw new LedgerError("Zero-amount postings are not allowed.");
    totals.set(line.asset, (totals.get(line.asset) ?? BigInt(0)) + line.amountMinor);
  }
  for (const [asset, total] of totals) if (total !== BigInt(0)) throw new LedgerError(`Entry "${input.key}" does not balance for ${asset} (off by ${total}).`);
}

/** Converts a whole-unit amount (as stored on CompensationObligation) to minor units. */
export function toMinor(amount: number, asset: string) {
  const decimals = KNOWN_ASSETS[asset]?.decimals;
  if (decimals === undefined) throw new LedgerError(`Unknown asset "${asset}".`);
  if (!Number.isSafeInteger(amount)) throw new LedgerError("Amounts must be whole numbers.");
  return BigInt(amount) * BigInt(10) ** BigInt(decimals);
}

type Tx = Prisma.TransactionClient;

async function accountId(tx: Tx, line: PostingLine) {
  const asset = KNOWN_ASSETS[line.asset];
  await tx.ledgerAsset.upsert({ where: { code: line.asset }, update: {}, create: { code: line.asset, kind: asset.kind, decimals: asset.decimals, network: asset.network ?? null } });
  const key = { ownerType: line.owner.type, ownerId: line.owner.id, purpose: line.purpose, assetCode: line.asset };
  const account = await tx.ledgerAccount.upsert({ where: { ownerType_ownerId_purpose_assetCode: key }, update: {}, create: key, select: { id: true } });
  return account.id;
}

/** Posts an entry once. Returns false when an entry with the same key already exists. */
export async function postJournal(input: JournalInput): Promise<boolean> {
  validateJournal(input);
  if (await db.journalEntry.findUnique({ where: { idempotencyKey: input.key }, select: { id: true } })) return false;
  try {
    await db.$transaction(async (tx) => {
      const entry = await tx.journalEntry.create({ data: { type: input.type, idempotencyKey: input.key, sourceType: input.sourceType, sourceId: input.sourceId, occurredAt: input.occurredAt, metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined } });
      for (const line of input.lines) {
        await tx.ledgerPosting.create({ data: { journalEntryId: entry.id, accountId: await accountId(tx, line), assetCode: line.asset, amountMinor: line.amountMinor } });
      }
    });
    return true;
  } catch (error) {
    // Another runner posted the same key first.
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return false;
    throw error;
  }
}

/**
 * Posts an entry inside the caller's transaction, so a state change and its ledger effect commit
 * together. Returns false when the key was already posted. Callers serialise on the source row
 * (for example the funding's version), so two runners cannot race on the same key.
 */
export async function postJournalInTx(tx: Tx, input: JournalInput): Promise<boolean> {
  validateJournal(input);
  if (await tx.journalEntry.findUnique({ where: { idempotencyKey: input.key }, select: { id: true } })) return false;
  const entry = await tx.journalEntry.create({ data: { type: input.type, idempotencyKey: input.key, sourceType: input.sourceType, sourceId: input.sourceId, occurredAt: input.occurredAt, metadata: (input.metadata ?? undefined) as Prisma.InputJsonValue | undefined } });
  for (const line of input.lines) {
    await tx.ledgerPosting.create({ data: { journalEntryId: entry.id, accountId: await accountId(tx, line), assetCode: line.asset, amountMinor: line.amountMinor } });
  }
  return true;
}

/** Balance of one account (sum of postings; positive = net debit). */
export async function accountBalance(owner: LedgerOwner, purpose: string, asset: string) {
  const account = await db.ledgerAccount.findUnique({ where: { ownerType_ownerId_purpose_assetCode: { ownerType: owner.type, ownerId: owner.id, purpose, assetCode: asset } }, select: { id: true } });
  if (!account) return BigInt(0);
  const sum = await db.ledgerPosting.aggregate({ where: { accountId: account.id }, _sum: { amountMinor: true } });
  return sum._sum.amountMinor ?? BigInt(0);
}
