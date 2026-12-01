# Storage architecture

## 1. What exists today (verified)

Kintovo does **not** use Vercel Blob. `src/server/storage.ts` defines a `PrivateStorageAdapter` (`put`, `get` and `remove`) with two drivers:

| Driver | When | Where the bytes go |
|---|---|---|
| `database` | Default on Vercel (`VERCEL` is set) | `StoredObject.bytes` (`bytea`) in Neon PostgreSQL |
| `local` | Default elsewhere (Docker) | `PRIVATE_UPLOAD_DIR` on disk |

How uploads and downloads work today:

- Uploads are posted through Server Actions as `FormData`. They are read into memory, validated (type, extension, magic bytes and size), hashed with SHA-256, stored, and recorded in `FileAsset`.
- On Vercel the limit is **4 MB** because function request bodies are capped at 4.5 MB.
- Downloads go through `GET /api/files/[fileId]`. That handler loads the `FileAsset`, collects the viewer's relationship facts, applies `canAccessFile()`, reads every byte from Postgres and streams them with `Cache-Control: no-store`.
- No file is public. Portfolio files on a published profile are readable by any signed-in user through the same route.

### File classification (from `FileAssetPurpose` and `canAccessFile`)

| Category | Purposes | Who can read |
|---|---|---|
| Public within the platform | `PORTFOLIO` on a public item of a published profile | Owner, staff, signed-in viewers |
| Private | `MILESTONE_SUBMISSION`, `PROJECT_MESSAGE`, `DISPUTE_EVIDENCE`, `CAMPAIGN_CONTENT` | Owner, project or campaign participants, Admin and Operations staff |
| Highly restricted | `TRUST_EVIDENCE` | Owner, Admin and Operations staff |
| Highly restricted | `IDENTITY_EVIDENCE` | Owner and Admins only |

Profile pictures are not uploaded; there is no avatar upload. Nothing needs a public-read bucket today.

## 2. Problems with the current approach

1. **Cost per GB.** Neon storage is $0.35/GB-month on Launch and Scale. Object storage costs $0.015–0.023/GB-month, so a file in Postgres costs 15–23 times as much to keep.
2. **Restore history grows with files.** Every upload is written into Postgres write-ahead history. That enlarges the point-in-time-restore window and its instant-restore charge ($0.20/GB-month), and it makes branches and backups heavier.
3. **Size ceiling.** 4 MB rules out creator video, design files and most recorded deliverables.
4. **Every download runs a function.** Each download is a Vercel function call that holds the whole file in memory and keeps a database connection busy while bytes are read.
5. **No malware scanning** and no quarantine state.

None of these is urgent at today's volumes. Each grows with use. Item 3 already limits the product.

## 3. Options compared

Prices were taken from the official pages on 1 December 2026 (see `infrastructure-cost-model.md` for sources).

| Criterion | Keep Postgres (`database` driver) | Neon Object Storage | Cloudflare R2 | Vercel Blob (private store) |
|---|---|---|---|---|
| Status | Running | Generally available (Neon blog, Aug 2026) | Generally available | Available on all plans; private stores need `@vercel/blob` ≥ 2.3 |
| Region | Same as the database | **Only `aws-us-east-1`, `aws-us-east-2`, `aws-eu-central-1`, `aws-ap-southeast-1`**; objects stay in the project region, no CDN | Global, with automatic placement | Region chosen when the store is created (19 regions) |
| Storage price | $0.35/GB-month | $0.023/GB-month (5 GB free) | $0.015/GB-month (10 GB free) | $0.023/GB-month (example price for iad1) |
| Operation charges | None | **None** | Writes $4.50/M, reads $0.36/M (1M and 10M free) | Advanced $5.00/M, simple $0.40/M |
| Download egress | Neon network allowance | Shares the project's 500 GB allowance, then $0.10/GB | **Free** | $0.05/GB |
| Max object | 4 MB in practice on Vercel | 5 GiB single upload, 10 GiB multipart | 5 GiB single, 4.995 TiB multipart | 5 TB |
| Presigned upload and download | n/a | Yes | Yes, up to 7 days; PUT, GET, HEAD and DELETE | Signed URLs; private reads normally go through a function |
| Branches with the database | Yes | **Yes, copy-on-write with each Neon branch** | No: use separate buckets per environment | No: use separate stores |
| Access control | Application | Credentials only (IP Allow does not apply) | API tokens per bucket | Store token or OIDC |
| Lifecycle rules, CORS | n/a | Not documented on the pages read | Documented S3 operations | Not stated |
| Migration effort from today | None | Medium | Medium | Medium |
| Lock-in | Low | Low (subset of the S3 API) | Low (S3 API) | Higher (SDK-specific) |

## 4. Recommendation

**Move file bytes out of Postgres into S3-compatible object storage behind the existing adapter interface.** The provider depends on one fact that only the Neon Console can confirm: the project's region.

- **If the Neon project is in `aws-us-east-1` or `aws-us-east-2`, use Neon Object Storage.**
  - It sits in the same region as the database and close to Vercel's `iad1` functions.
  - Files branch with the database, so preview and staging branches never see production identity evidence.
  - There are no per-operation charges, and it adds no new vendor, account or credential to secure.
  - Kintovo's files are private and downloaded rarely. Egress stays well inside the 500 GB allowance at every scenario in `scalability-assessment.md` up to about 1,000 active users.
- **If the project is in any other region, or creator media later makes downloads the dominant cost, use Cloudflare R2.**
  - Egress is free and per-object size limits are far higher.
  - Staging and production need separate buckets.
  - The database's region is not a constraint for R2.
- **Do not move the Neon project to another region to gain Object Storage.** A region change means a full database migration with downtime risk. The storage benefit does not justify it.
- **Vercel Blob is not recommended.**
  - It is the only option with charges on every operation and a fee on every download ($0.05/GB).
  - Private files must still be served through a function.
  - Its SDK is the least portable of the three.
  - Kintovo has no existing Vercel Blob investment to preserve.

This decision is recorded as ADR-001. Cost figures are in `infrastructure-cost-model.md`.

## Implementation status (2 December 2026)

**Built, switched off until configured** (`docs/object-storage-setup.md`):
- `src/server/object-storage.ts`: S3-compatible client (path-style, SigV4 via `aws4fetch`); presigned PUT bound to its content type; presigned GET with name and type.
- `FileAsset.storageProvider` and `bucket`; existing files are `LEGACY`. Reads work whenever `OBJECT_STORAGE_*` is set; new uploads go to the bucket only with `PRIVATE_STORAGE_DRIVER=s3`.
- Direct browser uploads: `/api/uploads`, the `UploadSession` table and `src/components/FileInput.tsx`. The server verifies the owner, size and file signature, and each upload can be claimed once. Abandoned uploads are removed by the outbox job.
- Downloads: same access check, then a 60-second presigned link; identity evidence is always proxied; falls back to the legacy copy.
- Copy of existing files: `scripts/copy-files-to-object-storage.ts` and the "Copy files to object storage" workflow (dry run, SHA-256 and size checks, originals kept).
- System health "Object storage" check.

Not built: malware scanning (§6), and retiring the database copies (§7 step 6, owner decision).
Direct uploads record the SHA-256 computed by the uploader's browser, because the server does not read the whole file.

## 5. Target design: provider-independent storage

Extend the existing interface instead of replacing it. Callers keep using `storeUpload` and `privateStorage()`.

```ts
interface ObjectStorage {
  createUploadUrl(input: { key: string; contentType: string; maxBytes: number; checksumSha256?: string; expiresInSeconds: number }): Promise<{ url: string; headers: Record<string, string> }>;
  createDownloadUrl(input: { key: string; fileName: string; contentType: string; expiresInSeconds: number }): Promise<string>;
  head(key: string): Promise<{ sizeBytes: number; contentType?: string; etag?: string } | null>;
  readRange(key: string, start: number, end: number): Promise<Buffer>; // signature and scanning checks
  get(key: string): Promise<Buffer>;                                   // compatibility with today's callers
  put(key: string, bytes: Buffer): Promise<void>;
  copy(sourceKey: string, targetKey: string): Promise<void>;
  remove(key: string): Promise<void>;
  // Multipart upload for files above about 100 MB, where the provider supports it:
  createMultipartUpload?(key: string, contentType: string): Promise<{ uploadId: string }>;
  createPartUploadUrl?(key: string, uploadId: string, part: number): Promise<string>;
  completeMultipartUpload?(key: string, uploadId: string, parts: { part: number; etag: string }[]): Promise<void>;
}
```

The adapters would be: `DatabaseStorage` (kept for rollback and local development), `LocalDiskStorage`, and one `S3CompatibleStorage` configured by endpoint, bucket, region and credentials. That one adapter covers Neon Object Storage and R2, which keeps a later switch to a configuration change plus a copy.

### Metadata changes to `FileAsset` (additive migration)

| Field | Today | Add |
|---|---|---|
| id, owner, purpose, storageKey, originalName, contentType, sizeBytes, sha256, related entity, deletedAt, createdAt | Present | — |
| `storageProvider` | — | `DATABASE`, `LOCAL`, `NEON_OBJECT` or `R2` (default `DATABASE` for existing rows) |
| `bucket` | — | Nullable |
| `status` | — | `PENDING_UPLOAD`, `QUARANTINED`, `AVAILABLE`, `REJECTED` or `DELETED` (existing rows: `AVAILABLE`) |
| `scanResult`, `scannedAt` | — | Malware scan outcome |
| `organisationId` | — | Nullable; derived from the project or campaign for reporting and retention |
| `updatedAt` | — | Present on the other models |

Visibility stays a policy decided by `purpose`, as `canAccessFile` already does. It is not a stored flag that could drift from the policy. Signed URLs are never stored; only keys are.

## 6. Secure upload flow

See `upload-and-access-flow.md` for the sequence diagram. In outline:

1. The browser asks the server for an upload slot with the file's name, type, size, purpose and the related entity.
2. The server checks the session, the user's permission for that entity and purpose, the type allow-list, the size limit and the user's quota. It creates a `FileAsset` with status `PENDING_UPLOAD` and returns a presigned PUT URL that expires in 5 minutes and is bound to that content type.
3. The browser uploads directly to the bucket, so Vercel's 4.5 MB limit no longer applies.
4. The browser calls "complete". The server runs `head()` to confirm the size, reads the first bytes to check the file signature, verifies the checksum, and sets the status to `QUARANTINED`.
5. A scan job reads the object and sets `AVAILABLE` or `REJECTED`. Downloads are refused until the file is `AVAILABLE`.
6. Downloads still go through `/api/files/[id]` for the policy check, which then redirects to a download URL valid for 60 seconds (`Content-Disposition: attachment`). Identity evidence may stay proxied so its URL never leaves the server.

Credentials never reach the browser. Uploads left in `PENDING_UPLOAD` for more than 24 hours are deleted by the cleanup job.

### Malware scanning

No scanner runs today. The options:

- **ClamAV** in a small container or worker (free; needs hosting, about 1–2 GB of RAM for signatures);
- a **managed scanning API** (per-file cost, no hosting);
- for Cloudflare R2, a scanning Worker.

Until a scanner is chosen, new uploads should stay `QUARANTINED` for staff-only purposes (trust and identity evidence are already staff-reviewed) and be released for participant purposes only after the signature checks. This is an owner decision (see `migration-roadmap.md`).

## 7. Migrating existing files out of Postgres

Nothing is deleted until verification and the rollback window have passed.

1. **Inventory.** Export `FileAsset` (id, storageKey, sizeBytes, sha256, purpose) joined to `StoredObject` (key, sizeBytes). Record the count and total bytes. List orphans in both directions.
2. **Copy.** A resumable script reads each `StoredObject`, writes it under the same key to the new bucket, and checks the SHA-256 and size against `FileAsset`. Then it sets `storageProvider` and `bucket` on that row in a separate transaction. It is idempotent and safe to rerun.
3. **Dual read.** The download route reads from the provider named on the row and falls back to `StoredObject` if the object is missing, logging every fallback.
4. **Switch writes.** Set `PRIVATE_STORAGE_DRIVER` to the new driver. New uploads use the new flow.
5. **Verify.** Re-hash a sample of at least 10%, and every `IDENTITY_EVIDENCE` file. Confirm zero fallbacks in the logs for 14 days.
6. **Retire.** After a rollback window of at least 30 days, and with owner approval, empty `StoredObject` and run a `VACUUM`. Keep the table until a later release.
7. **Rollback.** Before step 6, set the driver back to `database`. Rows still carry their keys, and the bytes are still in `StoredObject`. Uploads made after the switch must be copied back with the same script in reverse.

Production must not be touched until the script has run against a Neon branch copy of production.
