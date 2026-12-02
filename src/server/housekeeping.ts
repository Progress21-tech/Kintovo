import { db } from "@/server/db";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes purely technical records that have no further use, so these tables stay small
 * (database-architecture.md §4, observability-and-recovery.md §4). Run by the scheduled outbox
 * job. It never touches business or personal records (notifications, audit logs, files,
 * financial data); their retention needs the policy awaiting legal review.
 */
export async function purgeExpiredRecords(now = new Date()) {
  const [rateLimitBuckets, verificationTokens, finishedOutboxEvents] = await Promise.all([
    db.rateLimitBucket.deleteMany({ where: { expiresAt: { lt: now } } }),
    // Kept for a week after expiry so a "link expired" report can still be investigated.
    db.verificationToken.deleteMany({ where: { expires: { lt: new Date(now.getTime() - 7 * DAY_MS) } } }),
    db.outboxEvent.deleteMany({ where: { status: "DONE", processedAt: { lt: new Date(now.getTime() - 30 * DAY_MS) } } }),
  ]);
  return { rateLimitBuckets: rateLimitBuckets.count, verificationTokens: verificationTokens.count, finishedOutboxEvents: finishedOutboxEvents.count };
}
