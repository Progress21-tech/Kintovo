import { db } from "@/server/db";
import { OutboxSkip, registerOutboxHandler } from "@/server/outbox";
import { PAYMENT_OUTBOX, syncPaymentAttempt, syncRefund } from "@/server/finance/collections";

/**
 * Background checks for Stage 5B sandbox collections. They cover a missed or late webhook:
 * - payment.sync-attempt: verifies an attempt that is still open; retried with back-off until
 *   the processor gives a final answer (or the outbox gives up and it shows as dead work).
 * - payment.refund-retry: resolves an UNCERTAIN refund (looked up before anything is re-sent)
 *   or a pending one.
 * Without PAYSTACK sandbox configuration the handlers skip; nothing runs in production.
 */
const text = (value: unknown) => (typeof value === "string" ? value : "");

registerOutboxHandler(PAYMENT_OUTBOX.syncAttempt, async (payload) => {
  const attempt = await db.paymentAttempt.findUnique({ where: { id: text(payload.attemptId) } });
  if (!attempt) throw new OutboxSkip("The payment attempt no longer exists.");
  if (!["CREATED", "INITIALIZED", "PENDING"].includes(attempt.status)) throw new OutboxSkip(`Attempt is ${attempt.status}; nothing to do.`);
  const result = await syncPaymentAttempt(attempt.id);
  if (result.outcome === "PENDING") throw new Error("The processor has not given a final answer yet.");
  return `Payment ${result.outcome}; funding is ${result.fundingStatus}.`;
});

registerOutboxHandler(PAYMENT_OUTBOX.refundRetry, async (payload) => {
  const refund = await db.paymentRefund.findUnique({ where: { id: text(payload.refundId) } });
  if (!refund) throw new OutboxSkip("The refund no longer exists.");
  if (refund.status === "PROCESSED" || refund.status === "FAILED") throw new OutboxSkip(`Refund is ${refund.status}.`);
  const status = await syncRefund(refund.id);
  if (status !== "PROCESSED" && status !== "FAILED" && status !== "NEEDS_ATTENTION") throw new Error(`Refund is ${status}; checking again later.`);
  return `Refund ${status}.`;
});
