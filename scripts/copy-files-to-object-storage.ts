/**
 * Copies files stored in Postgres (StoredObject) to object storage (ADR-001; storage doc §7).
 *
 * For each FileAsset still on the LEGACY store: read its bytes, check the SHA-256 recorded at
 * upload, upload under the same key, confirm the size in the bucket, then mark the FileAsset
 * as S3. The original bytes are NOT deleted: downloads fall back to them, and they stay until
 * a later, separate retirement step after the rollback window. Safe to re-run: files already
 * copied are skipped, and an interrupted run continues where it stopped.
 *
 * Usage (needs DATABASE_URL, PRIVATE_STORAGE_DRIVER=s3 and OBJECT_STORAGE_*):
 *   npx tsx scripts/copy-files-to-object-storage.ts --dry-run   # report only
 *   npx tsx scripts/copy-files-to-object-storage.ts             # copy
 * Normally run from the "Copy files to object storage" GitHub workflow.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { db } from "../src/server/db";
import { objectStorage } from "../src/server/object-storage";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  const store = objectStorage();
  if (!store) throw new Error("Object storage is not configured: set PRIVATE_STORAGE_DRIVER=s3 and all OBJECT_STORAGE_* variables.");
  const summary = { dryRun, bucket: store.bucket, checked: 0, copied: 0, alreadyInBucket: 0, missingBytes: 0, checksumMismatch: 0, bytes: 0 };
  let cursor = "";
  for (;;) {
    const batch = await db.fileAsset.findMany({
      where: { storageProvider: "LEGACY", id: { gt: cursor } },
      orderBy: { id: "asc" }, take: 50,
      select: { id: true, storageKey: true, sha256: true, contentType: true },
    });
    if (!batch.length) break;
    for (const file of batch) {
      cursor = file.id;
      summary.checked += 1;
      const row = await db.storedObject.findUnique({ where: { key: file.storageKey }, select: { bytes: true } });
      if (!row) { summary.missingBytes += 1; console.warn(`missing bytes: file ${file.id} (key ${file.storageKey}); it may be on a local-disk store`); continue; }
      const bytes = Buffer.from(row.bytes);
      if (createHash("sha256").update(bytes).digest("hex") !== file.sha256) { summary.checksumMismatch += 1; console.warn(`checksum mismatch: file ${file.id}; left on the database store for review`); continue; }
      summary.bytes += bytes.length;
      if (dryRun) { summary.copied += 1; continue; }
      const existing = await store.head(file.storageKey);
      if (existing?.sizeBytes === bytes.length) summary.alreadyInBucket += 1;
      else await store.put(file.storageKey, bytes, file.contentType);
      const verified = await store.head(file.storageKey);
      if (!verified || verified.sizeBytes !== bytes.length) throw new Error(`Size check failed after upload for file ${file.id}; stopping without marking it copied.`);
      await db.fileAsset.update({ where: { id: file.id }, data: { storageProvider: "S3", bucket: store.bucket } });
      summary.copied += 1;
    }
  }
  console.log(JSON.stringify(summary, null, 2));
  if (summary.checksumMismatch || summary.missingBytes) console.log("Some files were not copied; they remain readable from the database store. See the warnings above.");
}

main().then(() => db.$disconnect()).catch(async (error) => {
  console.error(error instanceof Error ? error.message : error);
  await db.$disconnect();
  process.exit(1);
});
