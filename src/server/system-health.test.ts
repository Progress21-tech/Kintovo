import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

/**
 * System health checks and the Admin alert digest, against the local test database.
 * Creates a fictional Admin and a failed live compensation obligation, and removes them afterwards.
 */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `health_${randomUUID().slice(0, 8)}`;

describe("system health (database)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  let health: typeof import("./system-health");
  let adminId = "";
  let obligationId = "";
  const startedAt = new Date();

  before(async () => {
    ({ db } = await import("./db"));
    health = await import("./system-health");
    const admin = await db.user.create({ data: { name: "Health Admin", email: `${run}@example.test`, passwordHash: "x", platformRole: "ADMIN" } });
    adminId = admin.id;
    obligationId = (await db.compensationObligation.create({ data: { reference: `${run}-obl`, recipientId: admin.id, createdById: admin.id, amount: 1000, currency: "NGN", status: "FAILED", provider: "MANUAL", simulated: false } })).id;
    // Earlier local runs may have recorded an identical alert; start from a clean window.
    await db.auditLog.deleteMany({ where: { action: "SYSTEM_HEALTH_ALERT", entityType: "System" } });
  });

  after(async () => {
    await db.auditLog.deleteMany({ where: { action: "SYSTEM_HEALTH_ALERT", entityType: "System", createdAt: { gte: startedAt } } });
    await db.notification.deleteMany({ where: { userId: adminId } });
    await db.journalEntry.deleteMany({ where: { sourceId: obligationId } });
    await db.ledgerAccount.deleteMany({ where: { ownerId: adminId } });
    await db.compensationObligation.deleteMany({ where: { id: obligationId } });
    await db.user.deleteMany({ where: { id: adminId } });
  });

  test("reports every check with a status, and flags the failed obligation", async () => {
    const checks = await health.collectSystemHealth();
    assert.ok(checks.length >= 10);
    for (const item of checks) assert.ok(["ok", "warn", "fail"].includes(item.status), item.key);
    assert.equal(checks.find((item) => item.key === "schema")?.status, "ok");
    const obligations = checks.find((item) => item.key === "obligations");
    assert.equal(obligations?.status, "fail");
    assert.match(obligations!.summary, /failed/);
    assert.notEqual(health.worstStatus(checks), "ok");
  });

  test("alerts Admins once, then stays quiet while nothing changes", async () => {
    const sent: { to: string; title: string; body: string }[] = [];
    const sender = async (to: string, title: string, body: string) => { sent.push({ to, title, body }); };
    const first = await health.alertOnSystemHealth(sender);
    assert.ok(first.alerted >= 1);
    const mine = sent.find((item) => item.to === `${run}@example.test`);
    assert.ok(mine, "the test Admin is emailed");
    assert.match(mine!.body, /Compensation obligations/);
    const inApp = await db.notification.findFirst({ where: { userId: adminId, href: "/workspace/admin/health" } });
    assert.ok(inApp?.emailedAt, "in-app copy is marked as emailed so it is not sent twice");

    const second = await health.alertOnSystemHealth(sender);
    assert.equal(second.alerted, 0);
    assert.equal((second as { reason?: string }).reason, "unchanged since the last alert");
  });

  test("the problem signature ignores healthy checks and ordering", () => {
    const a = health.problemSignature([{ key: "b", area: "", label: "", status: "warn", summary: "" }, { key: "a", area: "", label: "", status: "fail", summary: "" }, { key: "c", area: "", label: "", status: "ok", summary: "" }]);
    assert.equal(a, "a:fail,b:warn");
  });
});
