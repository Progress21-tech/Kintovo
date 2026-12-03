import { db } from "@/server/db";
import { OutboxSkip, registerOutboxHandler } from "@/server/outbox";
import { getEscrowProvider } from "@/server/finance/escrow-provider";
import { ESCROW_OUTBOX, syncFunding } from "@/server/finance/funding";

/**
 * Executes queued escrow instructions (Stage 5A: the mock provider only). Each handler re-reads
 * the funding, does nothing if the instruction is no longer due, checks the provider's status
 * before acting (so a retry after an uncertain outcome never repeats an instruction), then
 * confirms the result by querying the provider again. Every instruction also carries the outbox
 * idempotency key, so a provider that is still PROCESSING an earlier attempt never receives a
 * second, different instruction.
 */
const text = (value: unknown) => (typeof value === "string" ? value : "");

async function due(fundingId: string, status: string) {
  const funding = await db.milestoneFunding.findUnique({ where: { id: fundingId } });
  if (!funding) throw new OutboxSkip("The funding no longer exists.");
  if (!funding.providerReference) throw new OutboxSkip("The funding has no provider reference.");
  if (funding.status !== status) throw new OutboxSkip(`Funding is ${funding.status}; nothing to do.`);
  return { funding, providerReference: funding.providerReference, provider: getEscrowProvider(funding.provider) };
}

registerOutboxHandler(ESCROW_OUTBOX.release, async (payload) => {
  const { funding, provider, providerReference } = await due(text(payload.fundingId), "RELEASE_REQUESTED");
  if ((await provider.getStatus(providerReference)).state === "FUNDED") await provider.release(providerReference, `${ESCROW_OUTBOX.release}:${funding.id}`);
  const result = await syncFunding(funding.id);
  if (result.status !== "RELEASED") throw new Error(`Provider has not confirmed the release yet (${result.outcome}).`);
  return "Provider confirmed the release.";
});

registerOutboxHandler(ESCROW_OUTBOX.refund, async (payload) => {
  const { funding, provider, providerReference } = await due(text(payload.fundingId), "REFUND_REQUESTED");
  if ((await provider.getStatus(providerReference)).state === "FUNDED") await provider.refund(providerReference, `${ESCROW_OUTBOX.refund}:${funding.id}`);
  const result = await syncFunding(funding.id);
  if (result.status !== "REFUNDED") throw new Error(`Provider has not confirmed the refund yet (${result.outcome}).`);
  return "Provider confirmed the refund.";
});

registerOutboxHandler(ESCROW_OUTBOX.split, async (payload) => {
  const { funding, provider, providerReference } = await due(text(payload.fundingId), "SPLIT_REQUESTED");
  const releaseMinor = BigInt(text(payload.releaseMinor) || "0");
  if ((await provider.getStatus(providerReference)).state === "FUNDED") await provider.split(providerReference, releaseMinor, `${ESCROW_OUTBOX.split}:${funding.id}`);
  const result = await syncFunding(funding.id);
  if (!["PARTIALLY_RELEASED", "RELEASED", "REFUNDED"].includes(result.status)) throw new Error(`Provider has not confirmed the settlement yet (${result.outcome}).`);
  return "Provider confirmed the settlement.";
});

registerOutboxHandler(ESCROW_OUTBOX.dispute, async (payload) => {
  const { funding, provider, providerReference } = await due(text(payload.fundingId), "ON_HOLD_DISPUTE");
  await provider.openDispute(providerReference, `${ESCROW_OUTBOX.dispute}:${funding.id}`);
  return "Provider notified of the dispute; it decides the outcome.";
});
