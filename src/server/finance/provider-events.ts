import { createHash } from "node:crypto";
import { db } from "@/server/db";
import { getEscrowProvider } from "@/server/finance/escrow-provider";
import { syncFunding } from "@/server/finance/funding";
import { processPaystackEvent } from "@/server/finance/collections";
import { processPremblyEvent } from "@/server/finance/kyc";
import { paystackSandbox } from "@/server/finance/paystack";
import { premblySandbox } from "@/server/finance/prembly";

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

/** Payment-processor and identity-provider events (Stage 5B): confirmed through their APIs. */
async function processNonEscrowEvent(row: { id: string; provider: string; eventId: string; eventType: string; reference: string | null }, retried: boolean): Promise<IngestResult> {
  try {
    const result = row.provider === "PAYSTACK" ? await processPaystackEvent(row) : await processPremblyEvent(row);
    const status = result.outcome === "UNKNOWN_REFERENCE" ? "FAILED" as const : "PROCESSED" as const;
    await db.providerEvent.update({ where: { id: row.id }, data: { status, processedAt: new Date(), note: `${retried ? "Retried. " : ""}${result.note}`.slice(0, 500) } });
    if (result.outcome === "UNKNOWN_REFERENCE") {
      if (!retried) await db.auditLog.create({ data: { action: "PROVIDER_EVENT_UNKNOWN_REFERENCE", entityType: "ProviderEvent", entityId: row.id } });
      return { status: 200, outcome: "UNKNOWN_REFERENCE", eventId: row.eventId };
    }
    return { status: 200, outcome: "PROCESSED", eventId: row.eventId };
  } catch (error) {
    await db.providerEvent.update({ where: { id: row.id }, data: { status: "FAILED", note: (error instanceof Error ? error.message : String(error)).slice(0, 500) } });
    return { status: 500, outcome: "FAILED", eventId: row.eventId };
  }
}

/** Applies a stored event: the funding is synced from the provider's status, never from the event body. */
async function processStoredEvent(row: { id: string; provider: string; eventId: string; eventType: string; reference: string | null }, retried = false): Promise<IngestResult> {
  if (row.provider === "PAYSTACK" || row.provider === "PREMBLY") return processNonEscrowEvent(row, retried);
  const funding = row.reference
    ? await db.milestoneFunding.findUnique({ where: { provider_providerReference: { provider: row.provider, providerReference: row.reference } }, select: { id: true } })
    : null;
  if (!funding) {
    await db.providerEvent.update({ where: { id: row.id }, data: { status: "FAILED", processedAt: new Date(), note: "No funding has this provider reference; Finance review required." } });
    if (!retried) await db.auditLog.create({ data: { action: "PROVIDER_EVENT_UNKNOWN_REFERENCE", entityType: "ProviderEvent", entityId: row.id } });
    return { status: 200, outcome: "UNKNOWN_REFERENCE", eventId: row.eventId };
  }
  try {
    const result = await syncFunding(funding.id, { providerEventId: row.eventId });
    await db.providerEvent.update({ where: { id: row.id }, data: { status: "PROCESSED", processedAt: new Date(), note: `${retried ? "Retried. " : ""}${result.outcome}: funding is ${result.status}.` } });
    return { status: 200, outcome: "PROCESSED", eventId: row.eventId, fundingStatus: result.status };
  } catch (error) {
    await db.providerEvent.update({ where: { id: row.id }, data: { status: "FAILED", note: (error instanceof Error ? error.message : String(error)).slice(0, 500) } });
    return { status: 500, outcome: "FAILED", eventId: row.eventId };
  }
}

export async function ingestProviderEvent(input: { provider: string; rawBody: string; headers: Headers; now?: Date }): Promise<IngestResult> {
  const adapter = getEscrowProvider(input.provider);
  if (!adapter.verifyWebhook(input.rawBody, input.headers, input.now)) return { status: 401, outcome: "INVALID_SIGNATURE" };
  let parsed;
  try { parsed = adapter.parseWebhook(input.rawBody); } catch { return { status: 400, outcome: "MALFORMED" }; }
  const payloadHash = createHash("sha256").update(input.rawBody).digest("hex");
  try {
    const row = await db.providerEvent.create({ data: { provider: adapter.name, eventId: parsed.eventId, eventType: parsed.type.slice(0, 100), reference: parsed.providerReference, payloadHash } });
    return processStoredEvent(row);
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
  }
  // A redelivery. Acknowledge it if the first delivery was processed; otherwise (the first attempt
  // failed, or crashed before finishing) process it again now, so a provider's retry is not wasted.
  const existing = await db.providerEvent.findUniqueOrThrow({ where: { provider_eventId: { provider: adapter.name, eventId: parsed.eventId } } });
  if (existing.status === "PROCESSED" || existing.status === "REJECTED") return { status: 200, outcome: "DUPLICATE", eventId: parsed.eventId };
  return processStoredEvent(existing, true);
}

/**
 * Stage 5B sandbox webhooks (Paystack, Prembly). Same pipeline as escrow events: verify the
 * signature, store once per (provider, eventId), then confirm through the provider's API. A
 * redelivery of an event that was not processed successfully is processed again.
 */
export async function ingestSandboxProviderEvent(input: { provider: "PAYSTACK" | "PREMBLY"; rawBody: string; headers: Headers }): Promise<IngestResult> {
  let parsed: { eventId: string; type: string; reference: string | null };
  if (input.provider === "PAYSTACK") {
    const client = paystackSandbox();
    if (!client.verifyWebhook(input.rawBody, input.headers)) return { status: 401, outcome: "INVALID_SIGNATURE" };
    try { const p = client.parseWebhook(input.rawBody); parsed = { eventId: p.eventId, type: p.type, reference: p.transactionReference }; } catch { return { status: 400, outcome: "MALFORMED" }; }
  } else {
    const client = premblySandbox();
    if (!client.verifyWebhook(input.rawBody, input.headers)) return { status: 401, outcome: "INVALID_SIGNATURE" };
    try { const p = client.parseWebhook(input.rawBody, input.headers); parsed = { eventId: p.eventId, type: p.type, reference: p.sessionId }; } catch { return { status: 400, outcome: "MALFORMED" }; }
  }
  const payloadHash = createHash("sha256").update(input.rawBody).digest("hex");
  try {
    const row = await db.providerEvent.create({ data: { provider: input.provider, eventId: parsed.eventId, eventType: parsed.type.slice(0, 100), reference: parsed.reference?.slice(0, 200) ?? null, payloadHash } });
    return processStoredEvent(row);
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === "P2002")) throw error;
  }
  const existing = await db.providerEvent.findUniqueOrThrow({ where: { provider_eventId: { provider: input.provider, eventId: parsed.eventId } } });
  if (existing.status === "PROCESSED" || existing.status === "REJECTED") return { status: 200, outcome: "DUPLICATE", eventId: parsed.eventId };
  return processStoredEvent(existing, true);
}

/**
 * Re-processes stored events that failed, or that were stored but never finished (a crash after
 * storing), oldest first. One event's error does not stop the others.
 */
export async function retryFailedProviderEvents(limit = 50, now = new Date()) {
  const stuckBefore = new Date(now.getTime() - 5 * 60 * 1000);
  const rows = await db.providerEvent.findMany({ where: { reference: { not: null }, OR: [{ status: "FAILED" }, { status: "RECEIVED", receivedAt: { lt: stuckBefore } }] }, orderBy: { receivedAt: "asc" }, take: limit });
  let processed = 0, failed = 0, unknown = 0;
  for (const row of rows) {
    const result = await processStoredEvent(row, true);
    if (result.outcome === "PROCESSED") processed += 1;
    else if (result.outcome === "UNKNOWN_REFERENCE") unknown += 1;
    else failed += 1;
  }
  return { processed, failed, unknown };
}
