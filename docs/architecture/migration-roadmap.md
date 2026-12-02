# Migration roadmap

Ordered by risk and dependency. Each step is reversible, and anything that touches production data or infrastructure needs explicit owner approval (marked **Approval**).

## Step 0: Production checks (this week, about an hour of owner time)

1. **Done 1 December 2026.** The migrations were applied with the GitHub workflow after the `NEON_DIRECT_URL` secret was updated with the current password. `/api/health` returns `schema: "current"`.
2. Record from the Neon Console in `docs/architecture/current-state-audit.md` §1:
   - region ID;
   - plan;
   - compute minimum and maximum;
   - scale-to-zero setting;
   - history retention;
   - database size, and the size of the `StoredObject` table (`SELECT pg_size_pretty(pg_total_relation_size('"StoredObject"'))`);
   - whether `DATABASE_URL` uses the `-pooler` host.
3. Record from Vercel: plan, function region (`iad1` observed), and whether Skew Protection is on. Check that Preview and Production variables do not share a database or keys. Confirm `CRON_SECRET` is set.
4. **Approval.** Move to Vercel Pro if needed for Skew Protection and frequent crons.

## Step 1: Visibility (done: Sentry, System health and alerts, the query panel; owner to do: run the first restore test and turn on query statistics, docs/operations-runbook.md)

- **Built 1 Dec 2026:**
  - Sentry integration (switched off until `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN` are set);
  - the staff **System health** page (`/workspace/admin/health`);
  - an Admin alert digest from the scheduled job.
- **Owner to do:**
  - create the Sentry project and set the DSNs in Vercel;
  - create an uptime monitor on `/api/health` (see `docs/monitoring-setup.md`).
- Enable `pg_stat_statements`. Review the top queries after one week.
- Write `docs/restore-tests.md` and perform the first branch restore test.

## Step 2: Safer deploys and environments (done: migrations apply automatically on push; preview builds migrate their own Neon branch when opted in; owner to do: enable preview branching, docs/environments-setup.md)

- Preview deployments use Neon branches created from a seeded staging branch (Neon's Vercel integration, or a GitHub Action).
- Separate database roles for the app and for migrations. **Approval**, because it changes production credentials. Test on a branch first.
- A migration step in GitHub Actions on merge to `main`, behind a protected environment with an approval.

## Step 3: Outbox and job runner (done 1 December 2026; see background-processing.md §2)

- Additive migration: `OutboxEvent`.
- Move these to the outbox: Paga provisioning, post-approval Paga transfers, account emails.
- Job route on a 5-minute Vercel Cron, with dead-letter alerts.
- Scheduled reconciliation of pending Paga transfers and payouts (read-only status checks; postings use the existing idempotent paths).

## Step 4: Object storage (built 2 December 2026, switched off until the bucket is created; see docs/object-storage-setup.md)

1. **Approval.** Confirm Neon Object Storage: the project is in `aws-us-east-2`, where it is available (ADR-001).
2. Implement `S3CompatibleStorage`, the presigned upload and completion flow, and the new `FileAsset` fields (additive migration).
3. Run against a Neon branch copy and a staging bucket. Run the browser journeys.
4. **Approval.** Switch new uploads in production; existing files are still served from `StoredObject`.
5. **Approval.** Copy existing files with checksum verification, then dual-read for 14 days.
6. **Approval**, after a rollback window of at least 30 days: empty `StoredObject`.
7. Malware scanning: **Approval** to choose between ClamAV and a managed API. Files stay quarantined until scanned.

## Step 5: AI gateway (deferred by the owner on 1 December 2026; keep for later)

- Move `scope-service.ts` behind `runCapability()` without changing behaviour.
- `AiRequest` logging, per-organisation caps, a budget alert.
- Add a Claude adapter. Add per-capability model configuration.
- Evaluation sets for brief analysis.

## Step 6: n8n (outbound event bridge built 2 December 2026, switched off until configured; see docs/n8n-setup.md. Hosting n8n is the owner's step.)

1. **Approval.** Self-hosted n8n VM with its own Postgres, backups and 2FA.
2. Signed event delivery from the outbox, and scoped `/api/automation/*` endpoints.
3. First workflows: weekly project digests, campaign report summaries (AI drafts for human review).

## Step 7: Payments ledger (shadow mode built 2 December 2026; see payment-readiness.md status)

- Additive tables: `Asset`, `LedgerAccount`, `JournalEntry`, `LedgerPosting`, `PaymentIntent`, `ProviderTransaction`, `FxQuote`.
- Post journal entries alongside today's records (shadow mode). Reconcile daily until they match.
- Migrate obligation amounts to `BigInt` minor units with an `assetId` (expand/contract).
- **Approval, plus legal and provider sign-off:** Paga Live; any USDT provider.

## Also done (2 December 2026)

- **Project page.** It loads only the latest 200 messages, 50 comments per task, and 20 submissions and 50 history entries per milestone. Previously it loaded all history, and showed the *oldest* 200 messages.
- **Housekeeping.** The daily job deletes expired rate limits, tokens more than 7 days past expiry, and background tasks finished more than 30 days ago (`src/server/housekeeping.ts`). Retention of business and personal records still waits for the legal review.
- **Indexes.** Intentionally none added without evidence. Use the query panel on System health first.

## Can wait

Read replicas, Redis or a hosted queue, partitioning, multi-region, a CDN for user files, search engines (Typesense, Elastic), microservices. Revisit each when a measured trigger in `scalability-assessment.md` is reached.

## Decisions that need the owner

| # | Decision | Recommended |
|---|---|---|
| 1 | Run the pending production migrations | Done (1 Dec 2026) |
| 2 | Vercel Pro | Yes (Skew Protection, cron cadence) |
| 3 | Storage provider | Neon Object Storage (the region is `aws-us-east-2`) |
| 4 | Malware scanning approach | Managed API first if volume is low; ClamAV if cost matters more than operating it |
| 5 | Monitoring vendor | Sentry plus one uptime checker |
| 6 | n8n hosting and licence confirmation | Self-hosted Community Edition |
| 7 | Separate database roles | Yes, after a branch test |
| 8 | Retention policy | Legal review of the proposal in the observability doc |
| 9 | Stablecoin provider and network | Not before legal and regulatory sign-off |
