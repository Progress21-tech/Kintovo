import { OutboxSkip, registerOutboxHandler } from "@/server/outbox";
import "@/server/finance/escrow-outbox";
import "@/server/finance/collections-outbox";

/**
 * Outbox handlers that live outside a feature module (ADR-004).
 *
 * Event types of the removed wallet provider (retired by DR-002) may still sit in the queue from
 * before its removal. They are closed as skipped, so nothing is retried and no alert is raised.
 */
for (const type of ["paga.provision", "paga.compensation", "paga.startPayout", "paga.usdTopUp"]) {
  registerOutboxHandler(type, async () => { throw new OutboxSkip("This payment provider was removed; nothing to do."); });
}

const text = (value: unknown) => (typeof value === "string" ? value : "");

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
