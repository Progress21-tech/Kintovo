# Target architecture

Evolve the existing platform; do not rebuild it. See `container-architecture.md` for diagrams.

## 1. What stays unchanged

- Next.js App Router on Vercel, as one deployable (modular monolith, ADR-002).
- Neon PostgreSQL as the system of record, in its current region (ADR-003).
- next-auth, the role model, server-side permission checks, the central file policy.
- Transactional state changes with audit records; idempotent provider references.
- The provider-neutral payment interface and the Paga Sandbox integration.
- The deterministic rules fallback for AI scoping.

## 2. What changes, and why

| Change | Why (evidence) | ADR |
|---|---|---|
| File bytes move from Postgres to S3-compatible object storage, with direct uploads | 15–23× storage cost per GB, restore history inflated by file bytes, a 4 MB upload ceiling, every download running a function | 001 |
| Pooled connections confirmed, separate database roles | Function concurrency against connection limits; least privilege | 003 |
| Transactional outbox and a scheduled job runner | `after()` side effects (Paga provisioning, transfers, account emails) have no retry | 004 |
| Self-hosted n8n for orchestration only | No integration exists; a trial must not become a dependency; core rules stay in the app | 005 |
| AI gateway with request logging | No cost tracking; a single provider-specific call; Claude and Gemini need to coexist | 006 |
| Provider-neutral multi-asset ledger (shadow mode first) | Obligations use `Int` major units; USD and USDT must be separate assets; a second provider needs a common ledger | 007 |
| Sentry, uptime checks, business monitors, tested restores | No alerting today; a migration gap reached production unnoticed | 008 |
| Plain-form actions report failures (done in this change) | 131 silent `return;` paths left users with buttons that did nothing | — |

## 3. What can wait

Read replicas, a hosted queue or Redis, table partitioning, search engines, multi-region, a CDN for private files, and service extraction. Each has a measured trigger in `scalability-assessment.md`.

## 4. Safest order

1. Production checks and migrations.
2. Monitoring.
3. Environment separation.
4. Outbox.
5. Object storage.
6. AI gateway (deferred by the owner).
7. n8n.
8. Ledger.

Details and approval points are in `migration-roadmap.md`.
