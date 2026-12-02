import "dotenv/config";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { after, before, describe, test } from "node:test";

/** Stage 3 operational signals: job-run records, job freshness, the jobs heartbeat and the migration gate. */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const ROOT = path.resolve(__dirname, "../..");

describe("migration safety gate", () => {
  test("refuses destructive statements unless approved, ignoring comments", async () => {
    const { checkMigrationSql } = await import("../../scripts/check-migrations.mjs");
    assert.deepEqual(checkMigrationSql(`CREATE TABLE "A" ("id" TEXT);\nCREATE INDEX "A_i" ON "A"("id");`), []);
    assert.deepEqual(checkMigrationSql(`ALTER TABLE "User" DROP COLUMN "name";`), ["drops an object"]);
    assert.deepEqual(checkMigrationSql(`DELETE FROM "Session";`), ["deletes rows"]);
    assert.deepEqual(checkMigrationSql(`ALTER TABLE "A" ALTER COLUMN "amount" SET DATA TYPE BIGINT;`), ["changes a column type"]);
    assert.deepEqual(checkMigrationSql(`ALTER TABLE "A" ALTER COLUMN "b" SET NOT NULL;`), ["makes a column required (fails or locks if rows have nulls)"]);
    assert.deepEqual(checkMigrationSql(`ALTER TABLE "A" RENAME COLUMN "b" TO "c";`), ["renames an object (breaks the running code)"]);
    assert.deepEqual(checkMigrationSql(`-- DROP TABLE "A" happens in a later release\nCREATE TABLE "B" ("id" TEXT);`), []);
    assert.deepEqual(checkMigrationSql(`-- kintovo: destructive-approved owner, column unused since 2027-01\nALTER TABLE "A" DROP COLUMN "b";`), []);
  });

  test("the committed migrations pass", () => {
    const output = execFileSync(process.execPath, [path.join(ROOT, "scripts/check-migrations.mjs")], { encoding: "utf8" });
    assert.match(output, /Migration check passed/);
  });
});

describe("job runs and freshness (database)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  let ops: typeof import("./ops");
  let health: typeof import("./system-health");
  let saved: { id: string }[] = [];

  before(async () => {
    ({ db } = await import("./db"));
    ops = await import("./ops");
    health = await import("./system-health");
    // Set aside existing run records so each test starts from a known state; restored afterwards.
    saved = await db.auditLog.findMany({ where: { action: "JOB_RUN", entityType: "Job" }, select: { id: true } });
    await db.auditLog.updateMany({ where: { id: { in: saved.map((row) => row.id) } }, data: { entityType: "JobArchivedByTest" } });
  });

  after(async () => {
    await db.auditLog.deleteMany({ where: { action: "JOB_RUN", entityType: "Job" } });
    await db.auditLog.updateMany({ where: { id: { in: saved.map((row) => row.id) } }, data: { entityType: "Job" } });
  });

  test("a job that has never run is reported as never, and the heartbeat is 503", async () => {
    const states = await ops.jobFreshness();
    assert.deepEqual(states.map((item) => item.state), ["never", "never"]);
    const { GET } = await import("../../app/api/health/jobs/route");
    const response = await GET();
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { status: "attention", jobs: { notifications: "never", outbox: "never" } });
  });

  test("runJob records success and a partial run; the heartbeat turns 200", async () => {
    const result = await ops.runJob("notifications", async () => ({ reminders: 2 }));
    assert.deepEqual(result, { reminders: 2 });
    await ops.runJob("outbox", async () => ({ outcome: "partial" as const, ledger: { error: "boom" } }));
    const states = await ops.jobFreshness();
    assert.deepEqual(states.map((item) => [item.job, item.state, item.lastOutcome]), [["notifications", "ok", "ok"], ["outbox", "ok", "partial"]]);
    const { GET } = await import("../../app/api/health/jobs/route");
    assert.equal((await GET()).status, 200);
    // A partial run is a warning on System health, not a failure.
    assert.equal(health.cronCheck(true, states).status, process.env.CRON_SECRET || process.env.JOB_SECRET ? "warn" : "fail");
  });

  test("a thrown job is recorded as failed and rethrown", async () => {
    await assert.rejects(ops.runJob("outbox", async () => { throw new Error("database unavailable"); }), /database unavailable/);
    const outbox = (await ops.jobFreshness()).find((item) => item.job === "outbox")!;
    assert.equal(outbox.state, "failed");
    const last = await db.auditLog.findFirstOrThrow({ where: { action: "JOB_RUN", entityId: "outbox" }, orderBy: { createdAt: "desc" } });
    assert.equal((last.metadata as { outcome: string }).outcome, "failed");
  });

  test("a run older than its window is late", async () => {
    const tooOld = new Date(Date.now() + 27 * 60 * 60 * 1000);
    const states = await ops.jobFreshness(tooOld);
    assert.ok(states.every((item) => item.state === "late"));
  });

  test("a failed step is reported and returned without stopping the job", async () => {
    const value = await ops.jobStep("outbox", "example", async () => { throw new Error("step broke"); });
    assert.deepEqual(value, { error: "step broke" });
    assert.equal(ops.stepFailed(value), true);
    assert.equal(ops.stepFailed({ removed: 0 }), false);
  });
});

describe("scheduled jobs health check", () => {
  test("off Vercel it is never a problem; on Vercel late or failed jobs fail", async () => {
    const { cronCheck } = await import("./system-health");
    const base = { label: "x", schedule: "daily", lastRunAt: new Date(), lastOutcome: "ok" as const };
    const late = [{ ...base, job: "outbox" as const, state: "late" as const }];
    const fine = [{ ...base, job: "outbox" as const, state: "ok" as const }];
    const secret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "x".repeat(32);
    try {
      assert.equal(cronCheck(false, late).status, "ok");
      assert.equal(cronCheck(true, late).status, "fail");
      assert.equal(cronCheck(true, fine).status, "ok");
      assert.equal(cronCheck(true, [{ ...base, job: "outbox", state: "never", lastRunAt: null, lastOutcome: null }]).status, "warn");
      delete process.env.CRON_SECRET;
      assert.equal(cronCheck(true, fine).status, process.env.JOB_SECRET ? "ok" : "fail");
    } finally {
      if (secret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = secret;
    }
  });
});
