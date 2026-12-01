# ADR-001: Storage provider

**Status:** Proposed. Needs owner approval. The region is confirmed as `aws-us-east-2`, so the rule below selects **Neon Object Storage**.

- **Current situation.** File bytes are stored in Neon Postgres (`StoredObject`) on Vercel, through `PrivateStorageAdapter`. There is a 4 MB upload limit, every download is proxied through a function, and there is no Vercel Blob.
- **Problem.**
  - Postgres storage costs 15–23× more per GB than object storage.
  - File bytes inflate restore history and branch contents.
  - The size ceiling blocks real deliverables and creator media.
  - There is no scanning.
- **Options considered.** Keep Postgres; Neon Object Storage; Cloudflare R2; Vercel Blob (private store).
- **Evidence.** `storage-architecture.md` §3; prices in `infrastructure-cost-model.md`. Neon Object Storage is generally available, but only in aws-us-east-1, aws-us-east-2, aws-eu-central-1 and aws-ap-southeast-1. Vercel functions run in `iad1`.
- **Recommendation.**
  - Use an S3-compatible adapter.
  - Use **Neon Object Storage** if the Neon project is in aws-us-east-1 or aws-us-east-2.
  - Otherwise use **Cloudflare R2**.
  - Never move the database region to obtain storage.
- **Reason.**
  - Neon Object Storage branches files with the database, which isolates sensitive files in previews.
  - It sits in the same region as the database and functions.
  - It has no per-operation fees and adds no new vendor.
  - At Kintovo's projected volume the providers' costs are nearly equal.
  - R2 wins whenever the region rules Neon out or when egress dominates.
- **Trade-offs.**
  - Neon Object Storage implements a subset of the S3 API. Its lifecycle and CORS support were not documented on the pages read, so test them before relying on them.
  - Neon egress is shared with Postgres.
  - R2 means another vendor and per-environment buckets.
- **Cost.** Under $1 a month at 1,000 users for either option. About $6 (R2) or about $79 (Neon) at 10,000 users with heavy media.
- **Security.**
  - Credentials stay on the server; presigned URLs are short-lived.
  - Identity files remain proxied.
  - IP Allow does not protect Neon Object Storage, so its credentials must be guarded.
  - No public buckets.
- **Migration.** Staged copy with checksum verification and dual reads (`storage-architecture.md` §7).
- **Reversal.** Set `PRIVATE_STORAGE_DRIVER` back. Bytes stay in `StoredObject` until the retirement step. Switching between Neon and R2 is a copy job, because both use the same adapter.
