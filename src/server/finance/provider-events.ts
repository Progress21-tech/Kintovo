import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { getEscrowProvider } from "@/server/finance/escrow-provider";
import { syncFunding } from "@/server/finance/funding";

/**
 * Provider webhook ingestion (Stage 5A boundary).
 * 1. Verify the signature with the provider's adapter (rejected events are not stored).
 * 2. Store the event; (provider, eventId) is unique, so a duplicate delivery is acknowledged and
 *    ignored.
 * 3. Process: the event is only a hint. The funding is brought in line with the provider's
 *    authoritative status query, which makes duplicate and out-of-order events harmless.
 */
export type IngestResult =
  | { status: 401; outcome: "INVALID_SIGNATURE" }
  | { status: 400; outcome: "MALFORMED" }
  | { status: 200; outcome: "DUPLICATE" | "UNKNOWN_REFERENCE" | "PROCESSED"; eventId: string; fundingStatus?: string }
  | { status: 500; outcome: "FAILED"; eventId: string };

export async function ingestProviderEvent(input: { provider: string; rawBody: string; headers: Headers; now?: Date }): Promise<IngestResult> {
  const adapter = getEscrowProvider(input.provider);
  if (!adapter.verifyWebhook(input.rawBody, input.headers, input.now)) return { status: 401, outcome: "INVALID_SIGNATURE" };
  let parsed;
  try { parsed = adapter.parseWebhook(input.rawBody); } catch { return { status: 400, outcome: "MALFORMED" }; }
  const payloadHash = createHash("sha256").update(input.rawBody).digest("hex");
  let eventRowId: string;
  try {
    const row = await db.providerEvent.create({ data: { provider: adapter.name, eventId: parsed.eventId, eventType: parsed.type.slice(0, 100), reference: parsed.providerReference, payloadHash } });
    eventRowId = row.id;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "P2002") return { status: 200, outcome: "DUPLICATE", eventId: parsed.eventId };
    throw error;
  }
  const funding = await db.milestoneFunding.findUnique({ where: { provider_providerReference: { provider: adapter.name, providerReference: parsed.providerReference } }, select: { id: true } });
  if (!funding) {
    await db.providerEvent.update({ where: { id: eventRowId }, data: { status: "FAILED", processedAt: new Date(), note: "No funding has this provider reference; Finance review required." } });
    await db.auditLog.create({ data: { action: "PROVIDER_EVENT_UNKNOWN_REFERENCE", entityType: "ProviderEvent", entityId: eventRowId } });
    return { status: 200, outcome: "UNKNOWN_REFERENCE", eventId: parsed.eventId };
  }
  try {
    const result = await syncFunding(funding.id, { providerEventId: parsed.eventId });
    await db.providerEvent.update({ where: { id: eventRowId }, data: { status: "PROCESSED", processedAt: new Date(), note: `${result.outcome}: funding is ${result.status}.` } });
    return { status: 200, outcome: "PROCESSED", eventId: parsed.eventId, fundingStatus: result.status };
  } catch (error) {
    await db.providerEvent.update({ where: { id: eventRowId }, data: { status: "FAILED", note: (error instanceof Error ? error.message : String(error)).slice(0, 500) } });
    return { status: 500, outcome: "FAILED", eventId: parsed.eventId };
  }
}

/** Re-processes stored events that failed (for example a conflict), oldest first. */
export async function retryFailedProviderEvents(limit = 50) {
  const rows = await db.providerEvent.findMany({ where: { status: "FAILED", reference: { not: null } }, orderBy: { receivedAt: "asc" }, take: limit });
  let processed = 0;
  for (const row of rows) {
    const funding = await db.milestoneFunding.findUnique({ where: { provider_providerReference: { provider: row.provider, providerReference: row.reference! } }, select: { id: true } });
    if (!funding) continue;
    const result = await syncFunding(funding.id, { providerEventId: row.eventId });
    await db.providerEvent.update({ where: { id: row.id }, data: { status: "PROCESSED", processedAt: new Date(), note: `Retried. ${result.outcome}: funding is ${result.status}.` } });
    processed += 1;
  }
  return { processed };
}
