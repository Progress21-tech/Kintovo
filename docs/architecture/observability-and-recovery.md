# Observability and recovery

## 1. What Kintovo actually has (1 December 2026)

| Capability | Status |
|---|---|
| Structured request-error logs | Yes: the `request_failed` JSON event from `instrumentation.ts`, visible in Vercel runtime logs |
| Health endpoint | Yes: `/api/health` (database and schema) |
| Audit trail | Yes: the `AuditLog` table |
| Error alerting | **Built, off until configured** (1 Dec 2026): Sentry on the server and in the browser. Needs `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN`. |
| Uptime monitoring | **Owner to set up**: an external monitor on `/api/health` (`docs/monitoring-setup.md`) |
| Log retention beyond Vercel's plan default | **No** |
| Database performance insight | Neon Console metrics only. `pg_stat_statements` status not known. |
| Job, webhook and payment monitoring | **Yes** (1 Dec 2026). `src/server/system-health.ts` checks stuck Paga transfers and payouts, unreimbursed reversals, failed provisioning, unprocessed webhooks, failed obligations, the email backlog, schema status and missing configuration. They are shown at `/workspace/admin/health` and emailed to Admins by the scheduled job when the set of problems changes. AI cost: deferred with the AI work. |
| Backups | Neon's point-in-time history only. Window not verified. **No restore has been tested.** |
| Disaster recovery plan | **None** |

Neither Vercel nor Neon high availability counts as Kintovo's disaster recovery until a restore has been performed and timed.

## 2. Tooling recommendation (avoid overlapping systems)

| Need | Tool | Why |
|---|---|---|
| Errors, traces, release tracking | **Sentry** (`@sentry/nextjs`), one project | First-class Next.js support, including Server Actions and `instrumentation.ts`; the free tier covers early volume. Check current pricing before committing. |
| Uptime | One external checker (for example Better Stack or UptimeRobot) on `/api/health` every minute, alerting on non-200 | Catches `schema: "behind"` and database outages |
| Logs | Vercel runtime logs. Add a log drain to the same vendor as uptime only if retention becomes a requirement. | Avoids a third tool |
| Database | Neon Console metrics and `pg_stat_statements` | Already included |
| Business monitors | A staff-only **/workspace/admin/health** page plus a daily digest email from the job runner, covering: `DEAD` outbox jobs, Paga transfers pending for more than 1 hour, unmatched webhooks, reconciliation exceptions, AI spend this month, storage used | Built from Kintovo's own tables; no extra vendor |

## 3. Alerts

| Alert | Condition | To |
|---|---|---|
| Site down or schema behind | `/api/health` non-200 for 2 minutes | Owner and on-call |
| Error spike | More than 20 `request_failed` events in 5 minutes, or a new error type in Sentry | Engineering |
| Payment stuck | Paga transfer or payout pending for more than 1 hour; a reversal without reimbursement | Finance |
| Job dead-lettered | Any outbox row becomes `DEAD` | Engineering |
| Webhook verification failures | More than 5 in 10 minutes | Engineering (possible misconfiguration or attack) |
| AI spend | Above 80% of the monthly budget | Owner |
| Storage growth | More than 20% week over week | Engineering |

## 4. Backup, restore and recovery

- **Backup policy:**
  - Neon point-in-time history, at least 7 days (Launch) or 30 days (Scale).
  - Plus a weekly logical dump (`pg_dump`, run from a GitHub Action with the direct URL) to separate storage with 90-day retention. This protects against account-level loss and gives a copy outside Neon.
  - Object storage: versioning or a nightly copy of new objects to a second bucket for identity and agreement evidence, where the provider supports it.
- **Restore test, quarterly:**
  1. Create a Neon branch at a timestamp from 24 hours ago.
  2. Point a preview deployment at it.
  3. Run the browser crawl script.
  4. Record the time taken and any problems in `docs/restore-tests.md`.
- **Targets to approve:** RPO of 15 minutes (from Neon history); RTO of 2 hours (branch restore plus redeploy).
- **Rollback procedures:**
  - Code: promote the previous Vercel deployment.
  - Schema: expand/contract migrations, so the previous code still works. Never roll back a migration that dropped data; restore from a branch instead.
  - Storage: the storage doc §7.
- **Incident investigation:**
  1. Start from the error digest shown to the user.
  2. Find the `request_failed` log with that digest to get the route, request ID and Prisma code.
  3. Correlate with Sentry and `AuditLog` entries for the entity.
- **Retention (proposal for legal review):**
  - Notifications: 12 months.
  - Rate-limit buckets: purge on expiry.
  - Audit logs: 7 years for financial events, 2 years for others.
  - Identity evidence: delete 90 days after a verification decision unless under dispute.
  - Webhook payload hashes: 2 years.
