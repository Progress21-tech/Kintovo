import { after } from "next/server";
import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Transactional outbox and job queue (ADR-004, docs/architecture/background-processing.md).
 *
 * Side effects that call an external provider are recorded as OutboxEvent rows, in the same
 * database transaction as the state change where possible, and executed by `processOutbox()`:
 * right after the request (via `after()`), and by the scheduled job route as a safety net.
 *
 * Guarantees:
 * - An event is enqueued at most once per `idempotencyKey`.
 * - Two runners never process the same event at the same time (`FOR UPDATE SKIP LOCKED`).
 * - A failing handler is retried with backoff; after MAX_ATTEMPTS it becomes DEAD and the
 *   System health check alerts Admins.
 * - Handlers must be idempotent: a retry after an uncertain outcome must not repeat a payment.
 *   Payment handlers reuse the original provider reference, which the provider treats as the same
 *   operation, or rely on a claim column that prevents a second submission.
 */

export const MAX_ATTEMPTS = 6;
const BACKOFF_MINUTES = [1, 5, 30, 120, 720];
const LOCK_MINUTES = 5;

/** Thrown by a handler when there is nothing to retry; the event is closed with this note. */
export class OutboxSkip extends Error {}

export type OutboxHandler = (payload: Record<string, unknown>) => Promise<string | void>;
const handlers = new Map<string, OutboxHandler>();

export function registerOutboxHandler(type: string, handler: OutboxHandler) {
  handlers.set(type, handler);
}

type Client = Prisma.TransactionClient | typeof db;

/** Records an event. Safe to call repeatedly: a second call with the same key is ignored. */
export async function enqueue(client: Client, input: { type: string; idempotencyKey: string; payload: Record<string, unknown>; runAfter?: Date }) {
  await client.outboxEvent.createMany({
    data: [{ type: input.type, idempotencyKey: input.idempotencyKey, payload: input.payload as Prisma.InputJsonValue, runAfter: input.runAfter ?? new Date() }],
    skipDuplicates: true,
  });
}

export function backoffDelayMs(attempts: number) {
  const minutes = BACKOFF_MINUTES[Math.min(Math.max(attempts, 1), BACKOFF_MINUTES.length) - 1];
  return minutes * 60 * 1000;
}

type ClaimedRow = { id: string; type: string; payload: unknown; attempts: number; idempotencyKey: string };

async function claim(limit: number, onlyKey?: string): Promise<ClaimedRow[]> {
  // Due PENDING events, or PROCESSING events whose runner died (lock expired).
  return db.$queryRaw<ClaimedRow[]>`
    UPDATE "OutboxEvent" SET "status" = 'PROCESSING', "lockedUntil" = NOW() + (${LOCK_MINUTES} * INTERVAL '1 minute'),
      "attempts" = "attempts" + 1, "updatedAt" = NOW()
    WHERE "id" IN (
      SELECT "id" FROM "OutboxEvent"
      WHERE ((("status" = 'PENDING' AND "runAfter" <= NOW()) OR ("status" = 'PROCESSING' AND "lockedUntil" < NOW())))
        AND (${onlyKey ?? null}::text IS NULL OR "idempotencyKey" = ${onlyKey ?? null}::text)
      ORDER BY "runAfter" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING "id", "type", "payload", "attempts", "idempotencyKey"`;
}

async function run(row: ClaimedRow) {
  const handler = handlers.get(row.type);
  try {
    if (!handler) throw new Error(`No handler registered for outbox event type "${row.type}".`);
    const note = await handler((row.payload ?? {}) as Record<string, unknown>);
    await db.outboxEvent.update({ where: { id: row.id }, data: { status: "DONE", processedAt: new Date(), lockedUntil: null, lastError: null, note: note ? note.slice(0, 500) : null } });
    return "done" as const;
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    if (error instanceof OutboxSkip) {
      await db.outboxEvent.update({ where: { id: row.id }, data: { status: "DONE", processedAt: new Date(), lockedUntil: null, note: message } });
      return "done" as const;
    }
    const dead = row.attempts >= MAX_ATTEMPTS;
    await db.outboxEvent.update({
      where: { id: row.id },
      data: dead
        ? { status: "DEAD", lockedUntil: null, lastError: message }
        : { status: "PENDING", lockedUntil: null, lastError: message, runAfter: new Date(Date.now() + backoffDelayMs(row.attempts)) },
    });
    console.error(JSON.stringify({ level: dead ? "error" : "warn", event: dead ? "outbox_dead" : "outbox_retry", type: row.type, key: row.idempotencyKey, attempts: row.attempts, message }));
    return dead ? ("dead" as const) : ("retry" as const);
  }
}

/** Processes due events. Returns counts for the job response and tests. */
export async function processOutbox(options: { limit?: number; onlyKey?: string } = {}) {
  await import("@/server/outbox-handlers"); // registers handlers (kept separate to avoid import cycles)
  const rows = await claim(options.limit ?? 25, options.onlyKey);
  const result = { claimed: rows.length, done: 0, retry: 0, dead: 0 };
  for (const row of rows) result[await run(row)] += 1;
  return result;
}

/**
 * Starts processing right after the response is sent (or immediately outside a request).
 * The scheduled job route processes anything this misses.
 */
export function kickOutbox(onlyKey?: string) {
  const work = () => processOutbox({ limit: onlyKey ? 1 : 10, onlyKey }).catch((error) => {
    console.error(JSON.stringify({ level: "error", event: "outbox_kick_failed", message: error instanceof Error ? error.message : String(error) }));
  });
  try {
    after(work);
  } catch {
    void work();
  }
}
