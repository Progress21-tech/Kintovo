import { createHmac } from "node:crypto";
import { enqueue } from "@/server/outbox";

/**
 * Outbound automation events for n8n (ADR-005; automation-and-ai.md §2). No AI is involved.
 *
 * Kintovo stays authoritative: events only tell n8n that something happened, for notifications
 * and reporting workflows. They are queued in the same transaction as the change (outbox) and
 * delivered with retries, each signed with HMAC-SHA256 over "<timestamp>.<body>".
 * Payloads carry identifiers and statuses only: never emails, bank details, identity data or
 * message text. Off unless N8N_WEBHOOK_URL (https) and N8N_WEBHOOK_SECRET (32+ characters) are set.
 */

export const AUTOMATION_EVENT_TYPE = "automation.deliver";

export type AutomationEvent =
  | { type: "user.registered"; aggregateId: string; data: { userId: string; accountType: string } }
  | { type: "milestone.approved"; aggregateId: string; data: { projectId: string; milestoneId: string; amount: number; currency: string } }
  | { type: "dispute.opened"; aggregateId: string; data: { projectId: string; disputeId: string; issueType: string } }
  | { type: "project.completed"; aggregateId: string; data: { projectId: string } }
  | { type: "campaign.content.published"; aggregateId: string; data: { campaignId: string; contentId: string } };

export function automationConfig() {
  const url = process.env.N8N_WEBHOOK_URL?.trim();
  const secret = process.env.N8N_WEBHOOK_SECRET?.trim();
  if (!url || !secret || secret.length < 32) return null;
  try { if (new URL(url).protocol !== "https:" && process.env.NODE_ENV === "production") return null; } catch { return null; }
  return { url, secret };
}

/** Signature n8n verifies: hex HMAC-SHA256 of `${timestamp}.${body}` with the shared secret. */
export function signAutomationBody(secret: string, timestamp: string, body: string) {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

/** Queues an event inside the caller's transaction. Does nothing while automation is not configured. */
export async function emitAutomationEvent(tx: Parameters<typeof enqueue>[0], event: AutomationEvent) {
  if (!automationConfig()) return;
  await enqueue(tx, {
    type: AUTOMATION_EVENT_TYPE,
    idempotencyKey: `automation:${event.type}:${event.aggregateId}`,
    payload: { type: event.type, aggregateId: event.aggregateId, occurredAt: new Date().toISOString(), data: event.data },
  });
}
