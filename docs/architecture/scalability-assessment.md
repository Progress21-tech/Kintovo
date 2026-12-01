# Scalability assessment

The user counts below are **planning assumptions, not claims about current usage**. "Active user" means someone who signs in at least weekly. The assumed workload per 1,000 active users:

- 30 concurrent sessions at peak;
- 200 projects or campaigns live;
- 2,000 file uploads a month, averaging 2 MB, or 10 MB once creator video is allowed;
- 5,000 AI calls a month;
- 1,000 payment events a month.

## Summary

| | 100 active | 1,000 active | 10,000 active |
|---|---|---|---|
| Architecture needed | Today's, with the production fixes | Pooled connections, object storage, outbox, monitoring | Same, plus search indexing, report snapshots, read-path caching, possibly a read replica |
| Main risk | Operational gaps (migrations, alerts) | Files in Postgres; side effects that are not retried | Heavy queries (project page, reports, search); payment event volume |

## 100 active users

- **Bottlenecks:** none from load. The risks are operational: a missed migration (found in production), cold starts after Neon scale-to-zero, no alerting.
- **Database:** under 1 GB. Smallest compute with scale-to-zero is fine. Enable a minimum compute during working hours if cold-start delays are noticed.
- **Files:** under 2 GB. Postgres storage is acceptable at this size, but the 4 MB cap already limits users.
- **Jobs:** the daily cron is enough for reminders. The `after()` side effects that are not retried are the real gap (Paga provisioning).
- **Concurrency:** about 5 concurrent functions; trivial.
- **Cost:** dominated by fixed plan fees (cost model).
- **Monitoring:** uptime check on `/api/health`, and error alerts on `request_failed`.
- **Actions:** production checks, migration discipline, monitoring.

## 1,000 active users

- **Bottlenecks:**
  - Connection count if the pooled endpoint is not used. 30–60 concurrent function instances × pool size can exceed direct-connection limits.
  - File reads through functions and Postgres.
  - Manual reconciliation of about 1,000 payment events a month.
- **Database:**
  - 2–5 GB of records, plus 20–50 GB of files if they stay in Postgres. File bytes would dominate the database bill ($0.35/GB-month) and restore history.
  - Compute of 0.5–1 CU at peak.
- **Files:** move to object storage (ADR-001), with direct uploads and per-purpose limits.
- **Jobs:** about 10k outbox jobs a month; Postgres `SKIP LOCKED` handles this easily. A 5-minute job cadence needs Vercel Pro.
- **Concurrency:** within Vercel defaults.
- **AI:** about 5k calls a month. Track cost per capability and set per-organisation caps.
- **Monitoring:** job failure (`DEAD`) alerts, reconciliation exception alerts, AI spend alert, storage growth.
- **Actions:** ADR-001, ADR-004, ADR-008 and the database roles.

## 10,000 active users

- **Bottlenecks:**
  - The unbounded project detail query.
  - Live report aggregation.
  - Talent search using `ILIKE` and filters.
  - AuditLog and Notification growth: tens of millions of rows within a year.
  - Payment webhooks arriving in bursts.
- **Database:**
  - 20–50 GB.
  - Paginate the project page.
  - Add `pg_trgm` or `tsvector` indexes for search.
  - Partition or archive Notification and AuditLog (retention policy).
  - Consider a read replica only for reporting, and only if `pg_stat_statements` shows reads competing with writes.
  - Compute of 1–2 CU.
- **Files:**
  - 300 GB–1 TB with creator media.
  - Downloads may reach 1–3 TB a month; R2's free egress becomes the deciding factor.
  - If Neon Object Storage was chosen, re-evaluate here. The adapter makes switching a copy job.
- **Jobs:** about 100k a month. Still within Postgres, but consider a hosted queue if sub-minute latency is needed.
- **Concurrency:** Vercel scales functions automatically. Watch the pooler's client limits; Neon's pooler supports thousands of clients.
- **AI:** about 50k calls a month. Cache repeated analyses, choose models per capability, and move batch work to off-peak jobs.
- **Payments:** about 10k events a month. Scheduled reconciliation is mandatory, along with a provider-neutral ledger (ADR-007) and a finance exceptions queue.
- **Monitoring:** p95 latency per route, slow query log, queue depth, webhook lag, storage and egress spend.

## What not to do yet

- No microservices, Kubernetes, Redis or Kafka. Nothing in these scenarios needs them.
- No read replicas or larger compute until measured.
- No multi-region deployment. The users are mainly in Nigeria. Vercel functions sit in `iad1`, which is near the likely database region. If the Neon project is confirmed in a US East region, keep the two together. Moving functions to Europe would add a database round trip to every query.
