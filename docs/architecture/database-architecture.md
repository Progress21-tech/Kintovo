# Database architecture (Neon PostgreSQL)

Neon stays the system of record (ADR-003). Nothing here requires replacing or moving it.

## 1. Current configuration

| Aspect | Verified in the repository | To read from the Neon Console |
|---|---|---|
| Client | Prisma 7.10 with `@prisma/adapter-pg` (node-postgres pool) | — |
| Runtime connection | `DATABASE_URL`. `prisma.config.ts` comments that it should be the **pooled** URL. Pool size can be capped with `DATABASE_POOL_MAX`. | Whether the production value uses the `-pooler` host |
| Migration connection | `DIRECT_URL`, unpooled. The migration workflow rewrites a `-pooler` host to the direct host. | — |
| Transactions | Interactive; client defaults raised to 10 s wait and 20 s timeout (reliability audit) | — |
| Region | **`aws-us-east-2` (Ohio)**, from the database host in the migration workflow log | Close to Vercel functions in `iad1`; keep both where they are |
| Plan, compute, autoscaling, scale-to-zero | — | Plan (Free, Launch or Scale), compute range, suspend timeout |
| Restore window | — | History retention (Free: 6 hours; Launch: up to 7 days; Scale: up to 30 days) |
| Branches | Migrations are tested only on the developer's local database | Existing branches |
| Size | — | Total size, and the share used by `StoredObject` |
| Roles | One role, used by both the app and migrations | Whether a separate role exists |

Schema: 82 models, 13 migrations, foreign-key indexes added on 20 November 2026. The `_prisma_migrations` table is checked by `/api/health`.

## 2. Connection strategy

- **Application traffic must use the pooled endpoint** (PgBouncer in transaction mode). Each Vercel function instance opens its own node-postgres pool. Without the pooler, concurrent instances can exhaust Postgres connections during traffic spikes. Set `DATABASE_POOL_MAX` between 1 and 3 on Vercel so that instances times pool size stays well under the pooler's client limit.
- **Migrations and administration use the direct endpoint** (`DIRECT_URL`), as now.
- **Separate roles (recommended):**
  - `kintovo_app` with data read and write rights only, used by `DATABASE_URL`;
  - `kintovo_migrator`, which owns the schema, used only by the migration workflow;
  - a read-only `kintovo_readonly` for reporting tools and n8n, if n8n ever needs direct reads (ADR-005 says it should not).

  Prisma works unchanged with these roles. This limits the damage if the app's credentials leak.
- Before changing any connection string, test it on a Neon branch through a preview deployment.

## 3. Schema review against the brief

| Need | Supported today? | Gap |
|---|---|---|
| Organisation isolation | Yes, by application checks (`organisationId` on Project and Campaign; membership look-ups) | No database-level enforcement (see security doc) |
| Role permissions | Yes: `PlatformRole`, `MembershipRole`, `canApproveSpend` | — |
| Project queries | Indexed | The project page loads all milestones, tasks, submissions and events unbounded; only messages are capped (200) |
| Talent search | Postgres filters on published, approved profiles | Full-text and ranking will need `tsvector` or `pg_trgm` past roughly 10k profiles |
| Financial records | CompensationObligation, LedgerEntry, Paga ledgers | No provider-neutral double-entry ledger; amounts in `Int` major units (ADR-007) |
| Multi-currency | A `currency` string on each record | No currency or asset table; no FX quote records outside Paga |
| Reconciliation | Paga status checks; a ledger reconcile action | No scheduled reconciliation (ADR-004) |
| File metadata | FileAsset | Provider, status and scan fields (storage doc) |
| Audit trail | AuditLog, written in the same transactions | No retention policy; indexed only by entity |
| Background jobs | — | Outbox table (ADR-004) |
| AI execution records | — | `AiRequest` table (ADR-006) |

## 4. Query and index findings

- Foreign-key indexes exist (migration `20261120090000`).
- **Project detail page.** One `findUnique` with 18 nested `include`s. Only messages (200) and portfolio previews (3) are capped. Long-running projects will grow this payload without bound. Paginate tasks, events and submissions per section, or cap each to the latest 50 with a "show all" link.
- `AuditLog` has only an index on `entityType` / `entityId`. Admin screens that filter by actor or date will need `@@index([actorId, createdAt])` and `@@index([createdAt])` once the table passes about 1M rows. Measure first with `EXPLAIN ANALYZE` on a production branch.
- `Notification @@index([userId, readAt, createdAt])` suits the inbox. The cron's email backlog query filters on `emailedAt`; add a partial index `WHERE "emailedAt" IS NULL` if that query exceeds 100 ms.
- No evidence yet of a slow query: production query statistics were not available. **Next step:** enable `pg_stat_statements` in the Neon Console and review the top 20 queries by total time after a week of traffic.

## 5. Scaling tools: when to use each

| Tool | Use when | Not before |
|---|---|---|
| Pooled endpoint | Now | — |
| Autoscaling compute range | Now: set a minimum that avoids cold starts during business hours (about 0.25–0.5 CU) and a maximum of 2 CU | — |
| Branches for previews and staging | Now (deployment doc) | — |
| Point-in-time restore | Now: confirm the window and test a restore (observability doc) | — |
| Read replica | Reports or search measurably slow down transactional queries | CPU on the primary is regularly above 60% from reads |
| Larger fixed compute | `pg_stat_statements` shows CPU-bound queries that cannot be fixed with indexes | — |
| Partitioning (AuditLog, Notification, ledger) | Tables pass about 50–100M rows | — |

## 6. Migration practice

1. Write migrations as additive (expand), deploy code that works with both shapes, then contract in a later release.
2. Test every migration on a Neon branch created from production: `prisma migrate deploy` against the branch, plus a preview deployment pointed at it.
3. Apply to production with the GitHub workflow **before** promoting code that needs it. `/api/health` returning `schema: "behind"` after a deploy is the signal that this step was missed. It was missed as of 1 December 2026.
4. Later, automate step 3: run `prisma migrate deploy` in a GitHub Action on merge to `main`, gated by a protected environment that needs an approval. Keep the Vercel build free of migrations.

## 7. Production data in development

Do not copy production into development branches without anonymisation. Neon branches copy everything, including bcrypt hashes, bank destinations (encrypted with `PAGA_BANK_ENCRYPTION_KEY`) and identity evidence bytes while files remain in `StoredObject`. Until an anonymising script exists:

- create staging data from `prisma/seed.ts`;
- restrict production-copy branches to Admins, for incident investigation only, and delete them afterwards.
