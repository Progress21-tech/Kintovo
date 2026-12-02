# Operations runbook

Step-by-step procedures for running Kintovo in production (observability-and-recovery.md).

## 1. Database restore test (do it once now, then every 3 months)

A backup you've never restored isn't a backup. Neon keeps a history of the database (7 days on Launch, 30 days on Scale), and a restore creates a **new branch**, so production is never touched.

1. **Create a branch from the past.** In the Neon Console → your project → **Branches** → **Create branch**:
   - **Parent:** `main`
   - **Include data up to:** a specific time, for example 24 hours ago
   - **Name:** `restore-test-YYYY-MM-DD`
2. **Copy its connection string** (pooled).
3. **Check the data on the branch:**
   - Open the branch in the Neon **SQL editor** and run `SELECT count(*) FROM "User";`, `SELECT count(*) FROM "Project";` and `SELECT max("createdAt") FROM "AuditLog";`.
   - Compare with production. The counts should be close, and the latest audit time should match the moment you chose.
   - Optional: point a Vercel preview at the branch, with that preview's `DATABASE_URL`, and sign in.
4. **Record the result** in `docs/restore-tests.md`: the date, the restore point, the time it took, and the outcome.
5. **Delete the test branch** when you're done. It contains real data.

**Targets:** lose no more than 15 minutes of data (the restore can be to any moment), and be back online within 2 hours.

## 1b. Restore drill from a full backup (monthly, about 10 minutes, no Neon access needed)

Neon's history (section 1) is short on the Free plan (6 hours) and lives with the same provider as the database. The restore drill proves that a complete, independent copy can be taken and restored:

1. GitHub → **Actions** → **Restore drill (database backup)** → **Run workflow**. It reads production only through the read-only role in the `restore-drill` environment secret `PRODUCTION_READONLY_URL` (docs/restore-drill-plan-2026-12-02.md §6, step 4), and needs your approval to start.
2. The workflow reads production and takes a full `pg_dump`. It restores the dump into a throwaway database, then checks:
   - every table is present;
   - row counts match production;
   - every migration is applied;
   - each file stored in the database still matches its SHA-256;
   - the ledger balances.
   The dump is then deleted. Nothing is uploaded or kept, and the public log shows only table names and pass or fail.
3. Copy the result and the two timings from the run's summary into `docs/restore-tests.md`.

If the drill fails, the backup is not usable: treat it as an incident and check the failure line before the next deploy. CI rehearses the same steps on its test database on every push, so a failure points at production data or access rather than at the drill itself.

Keeping backups *outside* Neon (for example an encrypted nightly dump in a separate storage account) is not set up. It needs an owner decision on where the copy lives and who holds the key (docs/stage3-infrastructure-report-2026-12-02.md, E).

## 2. Find slow database queries (before buying more database capacity)

1. In the Neon Console → **SQL editor** (on `main`), run once:
   ```sql
   CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
   ```
2. After a week of normal use, open **System health** as an Admin. The **Database: most expensive queries** section lists the top 10 queries by total time. The values in each query are hidden by Postgres.
3. Act only on evidence. If one query dominates, add an index or limit that page's data. Consider a bigger compute size or a read replica only if the database's CPU stays high after that (database-architecture.md §5).
4. To start measuring afresh, run `SELECT pg_stat_statements_reset();`.

## 3. Rolling back

| Problem | What to do |
|---|---|
| A deploy broke the site | Vercel → Deployments → the previous good deployment → **Promote to Production**. Takes seconds. |
| A database update broke something | Database updates only ever add things, so the previous deployment still works with the new database: promote it. Never undo an update by deleting tables. If data was damaged, restore a branch (section 1) and copy the affected rows back. |
| Object storage misbehaves | Set `PRIVATE_STORAGE_DRIVER` to `database` and redeploy. Files already in the bucket stay readable (docs/object-storage-setup.md). |
| Paga is failing | Paga tasks retry by themselves for about 15 hours. If one gives up, it appears under **System health → Background tasks** with a Retry button. |

## 4. When a user reports an error

1. Ask for the **reference** shown on the error page.
2. **Sentry:** search for that reference. You'll see the page, the code location and how often it happens.
3. **Vercel → Logs:** search for `request_failed` with that digest. You'll see the route, the request ID and any database error code. A database code of `P2021` or `P2022` means the database is behind its updates; check `/api/health`.
4. If it involves money, check **System health** and **Finance operations** before retrying anything. Background tasks never pay twice, but manual actions should be checked first.

## 5. Routine checks (weekly, 5 minutes)

- **System health → Scheduled jobs:** both jobs ran in the last day.

- **System health:** every row OK, and no background tasks listed.
- **Sentry:** no new unresolved issues.
- **UptimeRobot:** no downtime alerts.
- **Neon:** storage and compute usage in line with what you expect.
