import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

/**
 * Transactional outbox (ADR-004) against the test database. Every test uses its own keys
 * and processes only those keys, so it cannot touch other queued work.
 */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `obx_${randomUUID().slice(0, 8)}`;

describe("outbox (database)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  let outbox: typeof import("./outbox");
  const calls: Record<string, number> = {};
  const users: string[] = [];

  before(async () => {
    delete process.env.PAGA_ENABLE_SANDBOX;
    ({ db } = await import("./db"));
    outbox = await import("./outbox");
    outbox.registerOutboxHandler(`${run}.ok`, async (payload) => { calls[String(payload.n)] = (calls[String(payload.n)] ?? 0) + 1; return "worked"; });
    outbox.registerOutboxHandler(`${run}.fail`, async () => { throw new Error("provider unavailable"); });
    outbox.registerOutboxHandler(`${run}.skip`, async () => { throw new outbox.OutboxSkip("nothing to do"); });
  });

  after(async () => {
    await db.outboxEvent.deleteMany({ where: { OR: [{ idempotencyKey: { startsWith: run } }, { idempotencyKey: { contains: run } }] } });
    await db.pagaAccount.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
  });

  const read = (key: string) => db.outboxEvent.findUniqueOrThrow({ where: { idempotencyKey: key } });

  test("enqueueing the same key twice creates one event", async () => {
    const key = `${run}:dup`;
    await outbox.enqueue(db, { type: `${run}.ok`, idempotencyKey: key, payload: { n: "dup" } });
    await outbox.enqueue(db, { type: `${run}.ok`, idempotencyKey: key, payload: { n: "dup" } });
    assert.equal(await db.outboxEvent.count({ where: { idempotencyKey: key } }), 1);
  });

  test("a successful handler runs once and the event is closed", async () => {
    const key = `${run}:ok`;
    await outbox.enqueue(db, { type: `${run}.ok`, idempotencyKey: key, payload: { n: "ok" } });
    const [first, second] = await Promise.all([outbox.processOutbox({ onlyKey: key }), outbox.processOutbox({ onlyKey: key })]);
    assert.equal(first.claimed + second.claimed, 1, "two concurrent runners claim the event only once");
    assert.equal(calls.ok, 1);
    const event = await read(key);
    assert.equal(event.status, "DONE");
    assert.equal(event.note, "worked");
    assert.equal((await outbox.processOutbox({ onlyKey: key })).claimed, 0, "a finished event is not run again");
  });

  test("a failing handler is retried with backoff, then marked DEAD", async () => {
    const key = `${run}:fail`;
    await outbox.enqueue(db, { type: `${run}.fail`, idempotencyKey: key, payload: {} });
    let result = await outbox.processOutbox({ onlyKey: key });
    assert.equal(result.retry, 1);
    let event = await read(key);
    assert.equal(event.status, "PENDING");
    assert.equal(event.attempts, 1);
    assert.equal(event.lastError, "provider unavailable");
    assert.ok(event.runAfter.getTime() > Date.now() + 30_000, "the retry is scheduled in the future");
    assert.equal((await outbox.processOutbox({ onlyKey: key })).claimed, 0, "not retried before its time");
    for (let attempt = 2; attempt <= outbox.MAX_ATTEMPTS; attempt++) {
      await db.outboxEvent.update({ where: { idempotencyKey: key }, data: { runAfter: new Date(Date.now() - 1000) } });
      result = await outbox.processOutbox({ onlyKey: key });
    }
    assert.equal(result.dead, 1);
    event = await read(key);
    assert.equal(event.status, "DEAD");
    assert.equal(event.attempts, outbox.MAX_ATTEMPTS);
  });

  test("a skipped event is closed with its reason instead of retried", async () => {
    const key = `${run}:skip`;
    await outbox.enqueue(db, { type: `${run}.skip`, idempotencyKey: key, payload: {} });
    await outbox.processOutbox({ onlyKey: key });
    const event = await read(key);
    assert.equal(event.status, "DONE");
    assert.equal(event.note, "nothing to do");
  });

  test("an event whose runner died is picked up again after its lock expires", async () => {
    const key = `${run}:stale`;
    await outbox.enqueue(db, { type: `${run}.ok`, idempotencyKey: key, payload: { n: "stale" } });
    await db.outboxEvent.update({ where: { idempotencyKey: key }, data: { status: "PROCESSING", attempts: 1, lockedUntil: new Date(Date.now() - 1000) } });
    await outbox.processOutbox({ onlyKey: key });
    assert.equal((await read(key)).status, "DONE");
    assert.equal(calls.stale, 1);
  });

  test("backoff grows and stays capped", () => {
    assert.equal(outbox.backoffDelayMs(1), 60_000);
    assert.equal(outbox.backoffDelayMs(2), 5 * 60_000);
    assert.equal(outbox.backoffDelayMs(99), 12 * 60 * 60_000);
  });

  test("Paga handlers do nothing (and never call Paga) while Paga is disabled or the person isn't verified", async () => {
    const { OUTBOX_TYPES, outboxKeys } = await import("./outbox-handlers");
    const user = await db.user.create({ data: { name: "Outbox Test", email: `${run}@example.test`, passwordHash: "x" } });
    users.push(user.id);
    const provisionKey = outboxKeys.provision("user", user.id);
    await outbox.enqueue(db, { type: OUTBOX_TYPES.pagaProvision, idempotencyKey: provisionKey, payload: { kind: "user", id: user.id } });
    await outbox.processOutbox({ onlyKey: provisionKey });
    const provision = await read(provisionKey);
    assert.equal(provision.status, "DONE");
    assert.match(provision.note ?? "", /not enabled|before identity verification/);
    assert.equal(await db.pagaAccount.findUnique({ where: { userId: user.id } }), null, "DR-004: no Paga account is opened before identity verification");

    const missingKey = outboxKeys.compensation(`${run}-missing`);
    await outbox.enqueue(db, { type: OUTBOX_TYPES.pagaCompensation, idempotencyKey: missingKey, payload: { obligationId: `${run}-missing` } });
    await outbox.processOutbox({ onlyKey: missingKey });
    assert.match((await read(missingKey)).note ?? "", /no longer exists/);
  });
});
