# Kintovo architecture package (Stage 2)

Prepared 1 December 2026 from the repository, Kintovo's public production endpoints, the n8n instance connected through MCP, and official provider documentation. Facts that could not be verified without console access are marked as such; nothing is assumed.

## Implementation status (2 December 2026)

| Area | Status | Owner action needed |
|---|---|---|
| Production schema, automatic migrations | Done | None |
| Monitoring: Sentry, System health, Admin alerts, CI | Done | None (Sentry and UptimeRobot are set up) |
| Retry queue (outbox) for Paga side effects | Done | Optional: Vercel Pro, so the job runs every 5 min (`*/5 * * * *`) |
| Object storage (Neon) with direct uploads | Built, off | Create the bucket and settings (`docs/object-storage-setup.md`) |
| Payment ledger | Shadow mode | None. Review the "Payment ledger" check on System health |
| Project page limits, housekeeping, query panel | Done | Turn on `pg_stat_statements` (`docs/operations-runbook.md`) |
| Preview environments | Built, off | Enable Neon preview branching (`docs/environments-setup.md`) |
| Backups and restore | Runbook ready | Run the first restore test (`docs/operations-runbook.md`) |
| n8n bridge (no AI) | Built, off | Host n8n and add the settings (`docs/n8n-setup.md`) |
| AI gateway | Deferred by the owner | None |
| **Stage 3 hardening** (2 Dec 2026) | Done, see `docs/stage3-infrastructure-report-2026-12-02.md` | Run the restore drill; add the `/api/health/jobs` monitor |
| **Stage 4 financial architecture** (2 Dec 2026) | Design and approval package ready; nothing approved yet (`docs/finance/README.md`) | Decide the fund-flow model; send provider questions; brief counsel |

## Key findings

1. **Production database was behind its migrations. Resolved 1 December 2026.** The migration workflow had been failing because the `NEON_DIRECT_URL` GitHub secret held an outdated password. After the secret was updated, the workflow succeeded and `/api/health` returns `{"status":"ok","database":"ok","schema":"current"}`.
2. **There is no Vercel Blob.** Uploaded files are stored as bytes in Neon Postgres (`StoredObject`), capped at 4 MB on Vercel. Recommendation: move them to Neon Object Storage (the project is in `aws-us-east-2`, where it is available), behind the existing adapter interface so that Cloudflare R2 stays a cheap switch (ADR-001).
3. **n8n is not integrated with Kintovo yet.** It should orchestrate, never hold core records or move money (ADR-005).
4. **Side effects started after a response (Paga provisioning, transfers, account emails) are not retried.** Add a Postgres transactional outbox (ADR-004).
5. **The modular monolith on Vercel and Neon is sound** and should be kept (ADR-002, ADR-003).
6. **The Neon project is in `aws-us-east-2` (Ohio)**, confirmed from the migration workflow log on 1 December 2026. Vercel functions run in `iad1` (Washington, D.C.), so the two are close. Neon Object Storage is available in this region, so it is the recommended storage provider (ADR-001).
7. **AI gateway work is deferred** at the owner's request (1 December 2026). ADR-006 stays as the design for later.

## Documents

| Document | Contents |
|---|---|
| [current-state-audit.md](current-state-audit.md) | What runs today, how it was verified, workflow traces |
| [target-architecture.md](target-architecture.md) | What stays, what changes and why, what waits |
| [system-context.md](system-context.md) | External systems and users |
| [container-architecture.md](container-architecture.md) | Current and target containers (Mermaid) |
| [domain-boundaries.md](domain-boundaries.md) | The 19 domains mapped to the code |
| [database-architecture.md](database-architecture.md) | Neon connections, roles, schema gaps, indexes, migrations |
| [storage-architecture.md](storage-architecture.md) | Storage options compared, recommendation, interface, file migration |
| [upload-and-access-flow.md](upload-and-access-flow.md) | Current and target upload and download sequences |
| [background-processing.md](background-processing.md) | Outbox, job runner, retries |
| [automation-and-ai.md](automation-and-ai.md) | n8n responsibilities and hosting; AI gateway |
| [payment-readiness.md](payment-readiness.md) | Multi-asset ledger, adapters, regulatory dependencies |
| [security-and-access-control.md](security-and-access-control.md) | Access model, RLS decision, environment separation |
| [scalability-assessment.md](scalability-assessment.md) | 100, 1,000 and 10,000 active-user scenarios |
| [observability-and-recovery.md](observability-and-recovery.md) | Monitoring, alerts, backups, restore tests, retention |
| [infrastructure-cost-model.md](infrastructure-cost-model.md) | Known prices and estimates |
| [migration-roadmap.md](migration-roadmap.md) | Ordered steps and decisions for the owner |
| [architecture-decisions/](architecture-decisions/) | ADR-001 to ADR-008 |
