# Stage 3: infrastructure implementation and hardening report

2 December 2026. Scope: the Stage 3 brief (inspect, harden, test and document the infrastructure built in Stage 2), without redesigning it. Evidence comes from the repository, test runs, read-only requests to production (`https://kintovo.vercel.app`) and the public GitHub API. Anything that needs console access to Neon, Vercel, Sentry or UptimeRobot is marked **unable to verify**.

Note on the brief: it refers to a "Vercel storage implementation". Kintovo has no Vercel Blob. Files are stored in Postgres, with Neon Object Storage built and switched off (Stage 2, ADR-001). That is what was reviewed. No storage migration was started.

## A. Infrastructure audit

| Component | Status before Stage 3 | Evidence |
|---|---|---|
| Neon Postgres, schema and migrations | Implemented and verified | Production `/api/health` returns `{"status":"ok","database":"ok","schema":"current"}`; 16 migrations |
| Automatic migrations on push to `main` | Implemented, **needed improvement** | No check stopped a destructive or edited migration from reaching production |
| Transactions and idempotency (money paths) | Implemented and verified | Interactive transactions with 10 s and 20 s limits; outbox, Paga and ledger tests |
| Connection pooling | Implemented; **unable to verify** in production | `DATABASE_POOL_MAX` supported; whether Vercel uses the `-pooler` host and a small pool needs the Vercel console |
| Indexes and constraints | Implemented and verified | Foreign-key indexes (migration `20261120090000`); relations enforced by foreign keys; restore checks run with constraints restored |
| Query performance visibility | Partially implemented | System health panel built; `pg_stat_statements` not yet enabled in Neon |
| Backups and recovery | Partially implemented | Runbook only; **no restore had ever been performed** |
| File upload validation | Implemented and verified | Type, extension, size and file-signature checks (`storage.ts`, tests) |
| File access and authorisation | Implemented and verified | One policy (`canAccessFile`); identity evidence Admin-only; live `/api/files/…` without sign-in returns 401 |
| Signed upload and download URLs | Implemented, off until the bucket exists | 5-minute presigned PUT with a signed Content-Type; 60-second presigned GET |
| Upload failure cleanup | Implemented, **needed improvement** | An object whose size differed from the approved size stayed for up to 24 hours |
| Server Action authorisation | Implemented, **needed improvement** | Every action checked the caller, but only by convention: nothing failed if a new one forgot |
| API and webhook security | Implemented and verified | Live: job routes 401; Paga and attribution webhooks reject unsigned requests (401 or 400); the generic payment webhook is disabled (503) |
| Rate limiting | Implemented and verified | Sign-in, registration, password reset, direct uploads, referral clicks, AI requests |
| Security headers | Implemented and verified | Live: CSP, HSTS, `nosniff`, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy |
| Secrets | Implemented and verified | `.env*` git-ignored; no credentials found in tracked files; only 4 `NEXT_PUBLIC_*` values, none secret |
| Dependencies | **Needed improvement** | `npm audit`: 7 advisories (1 critical, 6 high), including 20 in `nodemailer`, which sends Kintovo's emails |
| Background queue (outbox) | Implemented and verified | Retries with backoff, `DEAD` after 6 attempts, System health shows `DEAD` tasks with a Retry button |
| Scheduled jobs | Implemented, **needed improvement** | Nothing recorded whether a job ran. System health only checked that the secret existed. Failures inside the outbox job were returned in a response nobody reads |
| Error tracking (Sentry) | Implemented, **needed improvement** | Unhandled errors reach Sentry. Caught errors on money paths (a Paga result that needs reconciliation, a webhook that could not be recorded) were only written to logs, so nobody was alerted |
| Uptime (UptimeRobot) | Implemented (owner confirmed) | Monitors `/api/health`. Alert routing: **unable to verify** |
| Structured logging | Partially implemented | Job, outbox and request failures were JSON; many older log lines were plain text |
| CI/CD | Implemented and verified | Type check, lint, full tests against Postgres 17 on every push and pull request |
| AI auto-fix workflow | Implemented and safe (parked) | `if: false`. If re-enabled: separate branch, type check, lint and tests, then a draft pull request only. No production secrets, no merge |
| Environment separation | Partially implemented; **unable to verify** | Preview database branching built and off; Vercel Preview and Production values need the console |
| Object storage, preview environments, n8n | Built, switched off (Stage 2) | Each waits on owner setup |

## B. Implementation report

| Change | Files | Why |
|---|---|---|
| Job-run records and freshness | `src/server/ops.ts` (new); `app/api/jobs/outbox/route.ts`; `app/api/jobs/notifications/route.ts` | Every run is recorded (`AuditLog`, action `JOB_RUN`) with its outcome and duration. A failing step (upload cleanup, housekeeping, ledger) is reported and marks the run `partial` without stopping the others. A crash is recorded as `failed` and returns 500 |
| Jobs heartbeat for UptimeRobot | `app/api/health/jobs/route.ts` (new) | Admin alerts are sent *by* a scheduled job, so they stop when the jobs stop. This endpoint returns 503 when a job is late (more than 26 hours), failed, or never ran. It returns job states only |
| System health: Scheduled jobs | `src/server/system-health.ts` | Shows each job's last run. Fails when a job is late or failed on Vercel |
| Caught errors reach Sentry | `reportError` in `ops.ts`, used in `paga-compensation.ts`, `paga-payouts.ts`, `notifications.ts`, the Paga webhooks, and the earnings, funding and registration actions | 20 money, email and sign-up failure paths now send an alert, not only a log line. Context is identifiers only |
| Migration safety gate | `scripts/check-migrations.mjs` (new); `ci.yml`; `migrate-neon.yml` | Refuses `DROP`, `TRUNCATE`, `DELETE`, type changes, `SET NOT NULL` and renames in new migrations unless the file carries `-- kintovo: destructive-approved <who and why>`. Refuses edits to committed migrations. Runs in CI and again just before production is migrated |
| Server Action guard test | `src/server/server-action-guards.test.ts` (new) | Fails if any exported Server Action, or the helpers it calls, never checks the caller. Sign-up and password reset are listed as public. Verified by adding an unguarded action: the test failed |
| Dependency fixes and CI audit gate | `package.json`, `package-lock.json`, `ci.yml` | `nodemailer` 7.0.13 → 10.6.2. Overrides: `effect` 3.22.5 (Prisma config), `cross-spawn` 7.1.2. `npm audit fix` for dev tools. `@types/nodemailer` removed (the package now ships its own types). CI fails on a high or critical advisory in production packages |
| Restore drill | `.github/workflows/restore-drill.yml`, `scripts/restore-drill.mjs` (new) | Manual workflow: full `pg_dump` of production, restored into a throwaway database, then verified: tables, row counts, migrations, stored-file SHA-256, ledger balance. The dump is deleted at the end; the public log shows pass or fail only |
| Restore rehearsal in CI | `ci.yml` | The same dump, restore and checks run against CI's test database on every push |
| Upload size mismatch | `src/server/storage.ts` | A direct upload whose size differs from the approved size is deleted at once instead of after 24 hours |
| Documentation | `docs/monitoring-setup.md`, `docs/operations-runbook.md` §1b and §5, `docs/restore-tests.md`, this report, `docs/architecture/README.md` | Second uptime monitor, restore drill procedure, weekly check |

**Configuration changes:** none in production. No new environment variables. **Dependencies:** none added. `nodemailer` upgraded; `@types/nodemailer` removed. **Schema:** no migration. Job runs use the existing `AuditLog` table, about 2 rows a day.

## C. Test report

| Test | Result |
|---|---|
| Full suite (`npm test`, local Postgres), 18 files | 93 of 93 pass (82 before Stage 3, 11 new) |
| New: migration gate (8 SQL cases plus the committed migrations) | Pass |
| New: job runs, freshness, heartbeat 503/200, failed and partial runs, late detection, health check states | Pass |
| New: Server Action guards (3 tests), plus a negative check with a deliberately unguarded action | Pass; the negative check failed as intended |
| Type check (`tsc --noEmit`) | Pass |
| Lint | 0 errors (7 earlier warnings about unused parameters remain) |
| `npm audit` (all packages) | 0 vulnerabilities (was 7: 1 critical, 6 high) |
| Email after the `nodemailer` upgrade: both email types sent to a local test SMTP server | Delivered; recipient and UTF-8 subject correct |
| Restore check script against the local database (62 tables) | PASS |
| Live, read-only probes of production | Health 200; job routes 401 without the secret; files 401; admin pages redirect to sign-in; unsigned webhooks refused; all security headers present |
| CI on GitHub after push (includes the restore rehearsal with real `pg_dump` and `pg_restore`) | Pass (run 46796986959): dependency audit, migration check, type check, lint, tests, and the backup and restore rehearsal. After deploy: `/api/health/jobs` is live and returns 503 `"never"` as expected; `/api/health` is ok |

**Not tested here:** the production restore drill (needs the owner to start it), Neon Object Storage and n8n against the real services (not set up yet), and the jobs heartbeat in production (it needs one daily cycle after this deploy).

## D. Reliability report

**Monitoring:**
- Sentry receives unhandled errors and, from this release, the handled money-path errors.
- UptimeRobot watches `/api/health`.
- A second monitor on `/api/health/jobs` is ready to add.
- System health shows payments, queue, jobs, storage, schema and ledger. It emails Admins daily through the job.

**Backup and restoration:**
- Neon point-in-time history applies; its window depends on the plan (**unable to verify**).
- The independent restore drill is built and rehearsed in CI.
- **No production restore has been performed yet.** Recovery is not proven until the drill has run against production and its result is recorded in `docs/restore-tests.md`.

**Recovery procedures** (`docs/operations-runbook.md`):
- Bad deploy: promote the previous Vercel deployment.
- Bad migration: migrations are additive and now gated, so the previous deployment still works. Data damage is repaired from a Neon branch.
- Storage problem: switch back to the database driver.
- Paga outage: the outbox retries for about 15 hours, then shows the task for a person to retry.

**Known operational risks:**

| Risk | Effect | Mitigation now |
|---|---|---|
| Jobs run once a day (Vercel Hobby) | Paga retries and alerts can be up to 24 hours late | Outbox also runs right after each action; Vercel Pro allows `*/5` |
| Backups only at Neon | A provider-level loss or an account problem affects both the database and its history | Restore drill proves a full dump works; off-provider copies need a decision (E) |
| One database role | A leaked app credential could alter the schema | Separate roles designed (database-architecture.md §2); needs the Neon console |
| No malware scanning of uploads | A harmful file could be shared between users | Type and signature checks; private downloads with `nosniff`; needs a scanning service (spend) |
| Older plain-text log lines | Harder to search | All new and money-path events are JSON |

## E. Outstanding issues

**Manual configuration (owner):**
1. Run **Restore drill (database backup)** in GitHub Actions and record the result in `docs/restore-tests.md`. *This is the main item keeping Stage 3 from complete.*
2. After 07:30 UTC on the day after this deploy, open `/api/health/jobs`. `"ok"` for both jobs confirms `CRON_SECRET` and the crons work. Then add it as a second UptimeRobot monitor (`docs/monitoring-setup.md`).
3. In Vercel, confirm that `DATABASE_URL` uses the `-pooler` host and set `DATABASE_POOL_MAX` to 3 (Production).
4. Confirm that the Vercel Preview and Production values do not share the database URL, storage keys or Paga keys.
5. Enable `pg_stat_statements`, set up SMTP, create the Neon bucket and enable preview branching: carried over from Stage 2.

**Needs provider approval or spend (founder decision):**
- Vercel Pro, for jobs every 5 minutes.
- An upload malware-scanning service.
- A Neon plan with a longer history window.

**Needs founder authorisation:**
- An off-provider backup: where an encrypted nightly dump lives and who holds the key.
- Separate database roles: needs Neon console changes and new connection strings.

**Cannot yet be verified:** the Neon plan and history window, pooler usage, Sentry alert rules, UptimeRobot alert routing, and Vercel environment separation. Each needs console access.

## F. Stage 3 completion assessment

**Substantially complete, with outstanding items.** The hardening work is implemented and tested. Each gap found in the audit is either fixed or listed in E with its owner action. Stage 3 is not marked complete because two critical items are still unverified in production:

1. **Database recovery:** the restore drill has not yet run against production.
2. **Scheduled jobs:** the jobs heartbeat needs one daily cycle after this deploy.

Both are owner actions that take a few minutes. Once both pass and are recorded, Stage 3 can be marked complete.

## Status update, 2026-12-02 (evening)

Both critical items in F are now verified in production:

1. **Database recovery: PASS.** Two drills ran against production with the read-only role `drill_readonly`, and both are recorded in `docs/restore-tests.md`:
   - Neon branch drill (run 46983762451): a current-data branch of production verified complete and consistent. A past-data (earlier moment) drill is still recommended.
   - Backup drill (run 46985887161): a full `pg_dump` restored outside Neon and verified (tables, row counts, migrations, file hashes, ledger balance).
2. **Scheduled jobs: PASS.** `/api/health/jobs` reported both jobs ok after a daily cycle.

**Stage 3 is complete for its critical items.** The non-critical items in E (owner configuration checks, spend decisions, off-provider backups, separate application database roles) stay open and do not block Stage 4.
