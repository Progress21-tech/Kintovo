import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { obligationPaidByWallet, pagaSandboxEnabled } from "@/server/wallet";
import { OutboxSkip, enqueue, registerOutboxHandler } from "@/server/outbox";
import { ensurePagaOrganisationAccount, ensurePagaUserAccount } from "@/server/paga-accounts";
import { transferApprovedMilestoneCompensation } from "@/server/paga-compensation";
import { startPagaBankTransfer } from "@/server/paga-payouts";
import { topUpPagaSubsidiaryAccount } from "@/server/paga";
import "@/server/finance/escrow-outbox";
import "@/server/finance/collections-outbox";

/**
 * Outbox handlers for Paga side effects. Each one re-reads current state, does nothing if the
 * work is already done, calls the existing guarded Paga function, then re-reads state to
 * decide between "done" and "retry later". None of them can cause a second payment:
 * - provisioning and transfers reuse the record's original Paga reference, which Paga treats
 *   as the same operation;
 * - a bank payout is claimed with `payoutStartedAt` before it is sent, and never re-sent;
 * - USD top-ups reuse the collection's `topUpReference`.
 */

export const OUTBOX_TYPES = {
  pagaProvision: "paga.provision",
  pagaCompensation: "paga.compensation",
  pagaStartPayout: "paga.startPayout",
  pagaUsdTopUp: "paga.usdTopUp",
} as const;

/** Paga Sandbox on and allowed in this deployment (testers only in production; DR-004). */
const pagaEnabled = () => pagaSandboxEnabled();
const text = (value: unknown) => (typeof value === "string" ? value : "");

export const outboxKeys = {
  provision: (kind: "user" | "organisation", id: string) => `paga.provision:${kind}:${id}`,
  compensation: (obligationId: string) => `paga.compensation:${obligationId}`,
  startPayout: (payoutId: string) => `paga.startPayout:${payoutId}`,
  usdTopUp: (collectionId: string) => `paga.usdTopUp:${collectionId}`,
};

registerOutboxHandler(OUTBOX_TYPES.pagaProvision, async (payload) => {
  const kind = payload.kind === "organisation" ? "organisation" : "user";
  const id = text(payload.id);
  let account;
  try {
    account = kind === "organisation" ? await ensurePagaOrganisationAccount(id) : await ensurePagaUserAccount(id);
  } catch (error) {
    // The user or organisation no longer exists, or a business has no owner: nothing to retry.
    if (error instanceof Error && /^(Cannot provision|A business owner must exist)/.test(error.message)) throw new OutboxSkip(error.message);
    throw error;
  }
  if (account.status === "ACTIVE") return "Paga account active.";
  if (!pagaEnabled()) throw new OutboxSkip("Paga is not enabled (PAGA_ENABLE_SANDBOX); the account stays pending.");
  throw new Error(account.provisioningError ?? "Paga has not confirmed the account yet.");
});

registerOutboxHandler(OUTBOX_TYPES.pagaCompensation, async (payload) => {
  const id = text(payload.obligationId);
  const read = () => db.compensationObligation.findUnique({ where: { id }, include: { pagaTransfer: true } });
  const before = await read();
  if (!before) throw new OutboxSkip("The obligation no longer exists.");
  if (before.status === "PROVIDER_CONFIRMED_PAID" || before.pagaTransfer?.completedAt) return "Paga already confirmed this transfer.";
  if (before.simulated || before.status !== "PENDING") throw new OutboxSkip(`Obligation is ${before.simulated ? "simulated" : before.status}; no Paga transfer is due.`);
  if (!pagaEnabled()) throw new OutboxSkip("Paga is not enabled; Finance settles this obligation manually.");
  // DR-004: only in the wallet payment mode, and never for a milestone paid through Paystack.
  if (!(await obligationPaidByWallet(id))) throw new OutboxSkip("This obligation isn't paid through Paga wallets (another payment mode applies); no transfer is made.");
  await transferApprovedMilestoneCompensation(id);
  const after = await read();
  if (after?.status === "PROVIDER_CONFIRMED_PAID" || after?.pagaTransfer?.completedAt) return "Paga confirmed the transfer.";
  throw new Error(after?.pagaTransfer?.failureReason ?? after?.failureReason ?? "Paga has not confirmed the transfer yet.");
});

registerOutboxHandler(OUTBOX_TYPES.pagaStartPayout, async (payload) => {
  const id = text(payload.payoutId);
  const read = () => db.pagaPayout.findUnique({ where: { id }, include: { withdrawalRequest: { select: { status: true } } } });
  const before = await read();
  if (!before) throw new OutboxSkip("The payout no longer exists.");
  if (before.payoutStartedAt || before.payoutTransactionId) return "The bank payout was already submitted.";
  if (before.withdrawalRequest.status !== "PROCESSING" || !before.chargeCompletedAt) throw new OutboxSkip("The withdrawal is not ready for a bank payout.");
  await startPagaBankTransfer(id);
  const after = await read();
  if (after?.payoutStartedAt) return "The bank payout was submitted to Paga.";
  throw new Error(after?.failureReason ?? "The bank payout has not been submitted yet.");
});

registerOutboxHandler(OUTBOX_TYPES.pagaUsdTopUp, async (payload) => {
  const id = text(payload.collectionId);
  const collection = await db.pagaUsdCollection.findUnique({ where: { id }, include: { account: { select: { accountReference: true } } } });
  if (!collection || !collection.creditedAmountMinor) throw new OutboxSkip("No credited USD collection to top up.");
  if (collection.status === "COMPLETED") return "The top-up is already complete.";
  const topUp = await topUpPagaSubsidiaryAccount({
    accountReference: collection.account.accountReference,
    referenceNumber: collection.topUpReference,
    amountNgn: (Number(collection.creditedAmountMinor) / 100).toFixed(2),
    narration: `USD collection ${collection.referenceNumber}`.slice(0, 100),
  });
  if (String(topUp.statusCode) !== "0") {
    const reason = "Paga has not confirmed the NGN account top-up; it will be retried with the same reference.";
    await db.pagaUsdCollection.update({ where: { id }, data: { failureReason: reason } });
    throw new Error(reason);
  }
  return "Paga accepted the NGN top-up.";
});

/**
 * Re-queues Paga work that was started before the outbox existed, or whose original event was
 * lost: failed or stale account provisioning, and pending live NGN obligations without a
 * confirmed transfer. Keys are stable, so nothing is queued twice; an event that already
 * finished (or is DEAD) is not re-created.
 */
export async function enqueueRecoverySweep() {
  if (!pagaEnabled()) return { provisioning: 0, compensation: 0 };
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
  const [accounts, obligations] = await Promise.all([
    db.pagaAccount.findMany({ where: { OR: [{ status: "FAILED" }, { status: "PENDING", createdAt: { lt: hourAgo } }] }, select: { userId: true, organisationId: true }, take: 200 }),
    db.compensationObligation.findMany({ where: { status: "PENDING", simulated: false, currency: "NGN", createdAt: { lt: tenMinutesAgo }, OR: [{ pagaTransfer: null }, { pagaTransfer: { completedAt: null } }] }, select: { id: true }, take: 200 }),
  ]);
  for (const account of accounts) {
    const kind = account.organisationId ? "organisation" : "user";
    const id = account.organisationId ?? account.userId;
    if (id) await enqueue(db, { type: OUTBOX_TYPES.pagaProvision, idempotencyKey: outboxKeys.provision(kind, id), payload: { kind, id } });
  }
  for (const obligation of obligations) {
    if (!(await obligationPaidByWallet(obligation.id))) continue;
    await enqueue(db, { type: OUTBOX_TYPES.pagaCompensation, idempotencyKey: outboxKeys.compensation(obligation.id), payload: { obligationId: obligation.id } });
  }
  return { provisioning: accounts.length, compensation: obligations.length };
}

/** Queues the Paga transfer for a new obligation. Call inside the transaction that creates it. */
export async function queueCompensation(tx: Prisma.TransactionClient | typeof db, obligationId: string) {
  if (!pagaEnabled() || !(await obligationPaidByWallet(obligationId, tx))) return;
  await enqueue(tx, { type: OUTBOX_TYPES.pagaCompensation, idempotencyKey: outboxKeys.compensation(obligationId), payload: { obligationId } });
}

/**
 * Attempts the queued transfer immediately (as before the outbox existed), so the user sees
 * the result right away. If it fails, the event stays queued and is retried with backoff.
 */
export async function processCompensationNow(obligationId: string) {
  if (!pagaEnabled()) return;
  const { processOutbox } = await import("@/server/outbox");
  await processOutbox({ onlyKey: outboxKeys.compensation(obligationId) }).catch((error) => {
    console.error(JSON.stringify({ level: "error", event: "outbox_immediate_failed", obligationId, message: error instanceof Error ? error.message : String(error) }));
  });
}

/** Delivers a signed automation event to n8n (src/server/automation.ts). Any non-2xx is retried. */
registerOutboxHandler("automation.deliver", async (payload) => {
  const { automationConfig, signAutomationBody } = await import("@/server/automation");
  const config = automationConfig();
  if (!config) throw new OutboxSkip("Automation is not configured (N8N_WEBHOOK_URL / N8N_WEBHOOK_SECRET); event not delivered.");
  const body = JSON.stringify({ id: `${text(payload.type)}:${text(payload.aggregateId)}`, ...payload });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const response = await fetch(config.url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Kintovo-Timestamp": timestamp, "X-Kintovo-Signature": `sha256=${signAutomationBody(config.secret, timestamp, body)}`, "X-Kintovo-Event": text(payload.type) },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`n8n answered HTTP ${response.status}.`);
  return `Delivered to n8n (HTTP ${response.status}).`;
});
