import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

/** Housekeeping deletes only expired technical records, never anything still in use. */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `hk_${randomUUID().slice(0, 8)}`;
const DAY = 24 * 60 * 60 * 1000;

describe("housekeeping (database)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;

  before(async () => { ({ db } = await import("./db")); });
  after(async () => {
    await db.rateLimitBucket.deleteMany({ where: { key: { startsWith: run } } });
    await db.verificationToken.deleteMany({ where: { identifier: { startsWith: run } } });
    await db.outboxEvent.deleteMany({ where: { idempotencyKey: { startsWith: run } } });
  });

  test("removes expired rate limits, long-expired tokens and old finished tasks only", async () => {
    const now = Date.now();
    await db.rateLimitBucket.createMany({ data: [
      { key: `${run}:old`, count: 1, windowStart: new Date(now - 2 * DAY), expiresAt: new Date(now - DAY) },
      { key: `${run}:live`, count: 1, windowStart: new Date(now), expiresAt: new Date(now + DAY) },
    ] });
    await db.verificationToken.createMany({ data: [
      { identifier: `${run}@a`, token: `${run}-old`, purpose: "email_verification", expires: new Date(now - 8 * DAY) },
      { identifier: `${run}@b`, token: `${run}-recent`, purpose: "email_verification", expires: new Date(now - 2 * DAY) },
    ] });
    await db.outboxEvent.createMany({ data: [
      { type: "test", idempotencyKey: `${run}:done-old`, payload: {}, status: "DONE", processedAt: new Date(now - 40 * DAY) },
      { type: "test", idempotencyKey: `${run}:done-new`, payload: {}, status: "DONE", processedAt: new Date(now - DAY) },
      { type: "test", idempotencyKey: `${run}:dead-old`, payload: {}, status: "DEAD", updatedAt: new Date(now - 40 * DAY) },
    ] });

    const { purgeExpiredRecords } = await import("./housekeeping");
    await purgeExpiredRecords();

    assert.deepEqual((await db.rateLimitBucket.findMany({ where: { key: { startsWith: run } }, select: { key: true } })).map((row) => row.key), [`${run}:live`]);
    assert.deepEqual((await db.verificationToken.findMany({ where: { identifier: { startsWith: run } }, select: { token: true } })).map((row) => row.token), [`${run}-recent`]);
    const events = (await db.outboxEvent.findMany({ where: { idempotencyKey: { startsWith: run } }, select: { idempotencyKey: true } })).map((row) => row.idempotencyKey).sort();
    assert.deepEqual(events, [`${run}:dead-old`, `${run}:done-new`], "failed tasks are kept for a person to review");
  });
});
