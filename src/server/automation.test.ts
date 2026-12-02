import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";

/** Outbound n8n automation events (ADR-005): off by default, signed, retried through the outbox. */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `au_${randomUUID().slice(0, 8)}`;
const SECRET = "test-automation-secret-at-least-32-chars";

describe("automation events (database + local receiver)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  let automation: typeof import("./automation");
  let outbox: typeof import("./outbox");
  let server: Server;
  let reply = 200;
  const received: { body: string; signature: string; timestamp: string; event: string }[] = [];

  before(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => { body += chunk; });
      req.on("end", () => {
        received.push({ body, signature: String(req.headers["x-kintovo-signature"]), timestamp: String(req.headers["x-kintovo-timestamp"]), event: String(req.headers["x-kintovo-event"]) });
        res.writeHead(reply).end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    ({ db } = await import("./db"));
    automation = await import("./automation");
    outbox = await import("./outbox");
  });

  after(async () => {
    server.close();
    await db.outboxEvent.deleteMany({ where: { idempotencyKey: { contains: run } } });
    delete process.env.N8N_WEBHOOK_URL;
    delete process.env.N8N_WEBHOOK_SECRET;
  });

  test("nothing is queued while automation is not configured", async () => {
    delete process.env.N8N_WEBHOOK_URL;
    await db.$transaction((tx) => automation.emitAutomationEvent(tx, { type: "project.completed", aggregateId: `${run}-off`, data: { projectId: `${run}-off` } }));
    assert.equal(await db.outboxEvent.count({ where: { idempotencyKey: { contains: `${run}-off` } } }), 0);
  });

  test("an event is delivered once, signed over timestamp and body", async () => {
    process.env.N8N_WEBHOOK_URL = `http://127.0.0.1:${(server.address() as { port: number }).port}/webhook`;
    process.env.N8N_WEBHOOK_SECRET = SECRET;
    const id = `${run}-p1`;
    await db.$transaction((tx) => automation.emitAutomationEvent(tx, { type: "project.completed", aggregateId: id, data: { projectId: id } }));
    await db.$transaction((tx) => automation.emitAutomationEvent(tx, { type: "project.completed", aggregateId: id, data: { projectId: id } }));
    const key = `automation:project.completed:${id}`;
    assert.equal(await db.outboxEvent.count({ where: { idempotencyKey: key } }), 1, "the same event is queued once");
    await outbox.processOutbox({ onlyKey: key });
    assert.equal(received.length, 1);
    const delivery = received[0];
    assert.equal(delivery.event, "project.completed");
    assert.equal(delivery.signature, `sha256=${automation.signAutomationBody(SECRET, delivery.timestamp, delivery.body)}`);
    const body = JSON.parse(delivery.body);
    assert.equal(body.type, "project.completed");
    assert.equal(body.data.projectId, id);
    assert.ok(!delivery.body.includes("@"), "no email addresses in the payload");
    assert.equal((await db.outboxEvent.findUniqueOrThrow({ where: { idempotencyKey: key } })).status, "DONE");
  });

  test("a failed delivery is retried later", async () => {
    reply = 503;
    const id = `${run}-p2`;
    await db.$transaction((tx) => automation.emitAutomationEvent(tx, { type: "project.completed", aggregateId: id, data: { projectId: id } }));
    const key = `automation:project.completed:${id}`;
    await outbox.processOutbox({ onlyKey: key });
    const event = await db.outboxEvent.findUniqueOrThrow({ where: { idempotencyKey: key } });
    assert.equal(event.status, "PENDING");
    assert.match(event.lastError ?? "", /HTTP 503/);
    reply = 200;
  });
});
