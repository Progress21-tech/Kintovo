import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

/**
 * Object storage (ADR-001) against an in-memory S3-compatible stand-in that records each
 * request. It checks the request shapes Kintovo sends (path-style URLs, SigV4 headers or
 * presigned query parameters, Range reads) and the direct-upload verification logic. It does
 * not validate signatures; System health checks the real bucket once one is configured.
 */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `os_${randomUUID().slice(0, 8)}`;
const BUCKET = "kintovo-test";

describe("object storage (database + fake S3)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  const objects = new Map<string, Buffer>();
  const requests: { method: string; url: string; authorised: boolean }[] = [];
  let server: Server;
  let uploadDir = "";
  let db: typeof import("./db").db;
  let storage: typeof import("./storage");
  let objectStorage: typeof import("./object-storage");
  const users: string[] = [];

  before(async () => {
    server = createServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      const authorised = Boolean(req.headers.authorization?.startsWith("AWS4-HMAC-SHA256") || url.searchParams.get("X-Amz-Signature"));
      requests.push({ method: req.method ?? "", url: url.pathname + url.search, authorised });
      if (!authorised) { res.writeHead(403).end("unsigned"); return; }
      const prefix = `/${BUCKET}/`;
      if (!url.pathname.startsWith(prefix)) { res.writeHead(404).end(); return; }
      const key = url.pathname.slice(prefix.length);
      const chunks: Buffer[] = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = objects.get(key);
        if (req.method === "PUT") { objects.set(key, Buffer.concat(chunks)); res.writeHead(200).end(); return; }
        if (req.method === "DELETE") { objects.delete(key); res.writeHead(204).end(); return; }
        if (!body) { res.writeHead(404).end(); return; }
        if (req.method === "HEAD") { res.writeHead(200, { "Content-Length": body.length }).end(); return; }
        const range = /^bytes=0-(\d+)$/.exec(req.headers.range ?? "");
        if (range) { const slice = body.subarray(0, Number(range[1]) + 1); res.writeHead(206, { "Content-Length": slice.length }).end(slice); return; }
        res.writeHead(200, { "Content-Length": body.length }).end(body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    uploadDir = await mkdtemp(path.join(os.tmpdir(), "kintovo-os-"));
    Object.assign(process.env, {
      PRIVATE_STORAGE_DRIVER: "s3", PRIVATE_UPLOAD_DIR: uploadDir,
      OBJECT_STORAGE_ENDPOINT: `http://127.0.0.1:${port}`, OBJECT_STORAGE_BUCKET: BUCKET,
      OBJECT_STORAGE_ACCESS_KEY: "test-access-key", OBJECT_STORAGE_SECRET_KEY: "test-secret-key", OBJECT_STORAGE_REGION: "us-east-2",
    });
    ({ db } = await import("./db"));
    storage = await import("./storage");
    objectStorage = await import("./object-storage");
  });

  after(async () => {
    server.close();
    await db.uploadSession.deleteMany({ where: { ownerId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    await rm(uploadDir, { recursive: true, force: true });
    for (const name of ["PRIVATE_STORAGE_DRIVER", "OBJECT_STORAGE_ENDPOINT", "OBJECT_STORAGE_BUCKET", "OBJECT_STORAGE_ACCESS_KEY", "OBJECT_STORAGE_SECRET_KEY", "OBJECT_STORAGE_REGION"]) delete process.env[name];
  });

  async function user() {
    const created = await db.user.create({ data: { name: "Storage Test", email: `${run}-${users.length}@example.test`, passwordHash: "x" } });
    users.push(created.id);
    return created.id;
  }

  test("stores, reads, measures and deletes with signed path-style requests", async () => {
    const store = objectStorage.objectStorage()!;
    assert.ok(store, "object storage is enabled by the settings");
    await store.put("test/2026-12/a", Buffer.from("%PDF-1.7 hello"), "application/pdf");
    assert.equal((await store.get("test/2026-12/a")).toString(), "%PDF-1.7 hello");
    assert.equal((await store.head("test/2026-12/a"))?.sizeBytes, 14);
    assert.equal((await store.readStart("test/2026-12/a", 5)).toString(), "%PDF-");
    await store.remove("test/2026-12/a");
    assert.equal(await store.head("test/2026-12/a"), null);
    assert.ok(requests.every((item) => item.authorised), "every request is SigV4-signed");
    assert.ok(requests.every((item) => item.url.startsWith(`/${BUCKET}/`)), "path-style addressing");
  });

  test("rejects keys that could escape the bucket layout", async () => {
    const store = objectStorage.objectStorage()!;
    await assert.rejects(store.put("../etc/passwd", Buffer.from("x")), /Invalid storage key/);
    await assert.rejects(store.put("Upper/Case", Buffer.from("x")), /Invalid storage key/);
  });

  test("an upload sent with a form is stored in the bucket and recorded as S3", async () => {
    const file = new File([Buffer.from("%PDF-1.7 via form")], "brief.pdf", { type: "application/pdf" });
    const stored = await storage.storeUpload(file, "MILESTONE_SUBMISSION");
    assert.ok(stored && !storage.isUploadError(stored));
    assert.equal(stored.storageProvider, "S3");
    assert.equal(stored.bucket, BUCKET);
    assert.equal((await storage.readStoredFile(stored)).toString(), "%PDF-1.7 via form");
  });

  test("a direct upload is verified, claimed once and refused for anyone else", async () => {
    const store = objectStorage.objectStorage()!;
    const owner = await user();
    const other = await user();
    const bytes = Buffer.from("%PDF-1.7 direct upload");
    const key = `direct/2026-12/${randomUUID()}`;
    const session = await db.uploadSession.create({ data: { ownerId: owner, storageKey: key, bucket: BUCKET, originalName: "plan.pdf", contentType: "application/pdf", sizeBytes: bytes.length, sha256: "a".repeat(64), expiresAt: new Date(Date.now() + 300_000) } });

    const presigned = new URL(await store.presignUpload(key, "application/pdf", 300));
    assert.equal(presigned.searchParams.get("X-Amz-Expires"), "300");
    assert.ok(presigned.searchParams.get("X-Amz-Signature"));
    assert.ok(presigned.searchParams.get("X-Amz-SignedHeaders")?.includes("content-type"), "the upload is bound to its content type");
    const browserPut = await fetch(presigned, { method: "PUT", body: bytes, headers: { "Content-Type": "application/pdf" } });
    assert.equal(browserPut.status, 200);

    const form = new FormData();
    form.set(storage.uploadIdField("attachment"), session.id);
    assert.equal(storage.hasFormUpload(form, "attachment"), true);
    assert.equal(await storage.precheckFormUpload(form, "attachment", other), "The uploaded file has expired. Attach it again.");
    assert.equal(await storage.precheckFormUpload(form, "attachment", owner), null);
    const refused = await storage.storeFormUpload(form, "attachment", "PROJECT_MESSAGE", other);
    assert.ok(refused && storage.isUploadError(refused), "another user cannot claim the upload");

    const stored = await storage.storeFormUpload(form, "attachment", "PROJECT_MESSAGE", owner);
    assert.ok(stored && !storage.isUploadError(stored));
    assert.equal(stored.storageKey, key);
    assert.equal(stored.sizeBytes, bytes.length);
    assert.equal(stored.storageProvider, "S3");
    const again = await storage.storeFormUpload(form, "attachment", "PROJECT_MESSAGE", owner);
    assert.ok(again && storage.isUploadError(again), "an upload can be attached only once");
  });

  test("a direct upload whose contents do not match its declared type is rejected and deleted", async () => {
    const owner = await user();
    const key = `direct/2026-12/${randomUUID()}`;
    objects.set(key, Buffer.from("this is not a pdf"));
    const session = await db.uploadSession.create({ data: { ownerId: owner, storageKey: key, bucket: BUCKET, originalName: "fake.pdf", contentType: "application/pdf", sizeBytes: 17, sha256: "b".repeat(64), expiresAt: new Date(Date.now() + 300_000) } });
    const form = new FormData();
    form.set(storage.uploadIdField("attachment"), session.id);
    const result = await storage.storeFormUpload(form, "attachment", "PROJECT_MESSAGE", owner);
    assert.ok(result && storage.isUploadError(result));
    assert.match(result.error, /contents do not match/);
    assert.equal(objects.has(key), false, "the rejected object is removed from the bucket");
  });

  test("switching new uploads back to the database keeps bucket files readable", async () => {
    const store = objectStorage.objectStorage()!;
    await store.put("test/2026-12/kept", Buffer.from("still here"), "text/plain");
    process.env.PRIVATE_STORAGE_DRIVER = "database";
    try {
      assert.equal(objectStorage.objectStorageForUploads(), null, "new uploads no longer go to the bucket");
      const stored = await storage.storeUpload(new File([Buffer.from("%PDF-1.7 db")], "x.pdf", { type: "application/pdf" }), "PORTFOLIO");
      assert.ok(stored && !storage.isUploadError(stored));
      assert.equal(stored.storageProvider, "LEGACY");
      assert.equal((await storage.readStoredFile({ storageKey: "test/2026-12/kept", storageProvider: "S3" })).toString(), "still here");
    } finally {
      process.env.PRIVATE_STORAGE_DRIVER = "s3";
    }
  });

  test("a file missing from the bucket falls back to the legacy copy", async () => {
    const legacyKey = `fallback/2026-12/${randomUUID()}`;
    const { privateStorage } = storage;
    await privateStorage().put(legacyKey, Buffer.from("legacy bytes"));
    assert.equal((await storage.readStoredFile({ storageKey: legacyKey, storageProvider: "S3" })).toString(), "legacy bytes");
  });

  test("download links set the file name and type and expire quickly", async () => {
    const url = new URL(await objectStorage.objectStorage()!.presignDownload("test/2026-12/b", { fileName: "Résumé final.pdf", contentType: "application/pdf", inline: true }, 60));
    assert.equal(url.searchParams.get("X-Amz-Expires"), "60");
    assert.equal(url.searchParams.get("response-content-type"), "application/pdf");
    assert.match(url.searchParams.get("response-content-disposition") ?? "", /^inline; filename="R_sum_ final.pdf"; filename\*=UTF-8''R%C3%A9sum%C3%A9%20final.pdf$/);
  });
});
