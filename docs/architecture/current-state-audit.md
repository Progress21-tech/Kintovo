# Current-state audit

Audit date: 1 December 2026. Repository state: `main` after commit b6448f6 plus the silent-form fixes in this change.

Every statement below was checked against the code, the public production endpoints, or an official provider page. Where something could not be checked, it is listed under **Not verified** rather than assumed.

## 1. How the facts were obtained

| Source | What it established |
|---|---|
| Repository (`package.json`, `prisma/`, `app/`, `src/server/`, `.github/workflows/`, `vercel.json`, `next.config.ts`) | Stack, routes, data model, integrations, jobs, deployment process |
| `GET https://kintovo.vercel.app/api/health` (1 Dec 2026, 02:39 UTC) | `503 {"status":"degraded","database":"ok","schema":"behind"}` |
| `x-vercel-id` response headers on the same requests | `lhr1::iad1::…`: requests enter at the London edge and functions execute in `iad1` (Washington, D.C.) |
| The n8n instance connected to Claude through MCP (read-only listing) | 16 workflows, all for an unrelated project; none reference Kintovo |
| Official documentation for Neon, Cloudflare R2, Vercel and n8n (fetched 1 Dec 2026) | Feature availability, regions and prices used in the storage and cost documents |

**Not verified** (no console or API access from this environment):

- the Neon project's plan, compute size, autoscaling limits, database size, branches and restore window. The region is now known: `aws-us-east-2`, from the database host in the migration workflow log, shared by the owner on 1 December 2026;
- the Vercel plan, environment variables per environment, and whether Skew Protection is on;
- whether `DATABASE_URL` in production uses Neon's pooled (`-pooler`) host.

The owner should read these from the Neon and Vercel consoles. `migration-roadmap.md` step 0 lists exactly what to record.

## 2. Production finding (resolved 1 December 2026)

**Resolved.** The workflow had failed because the `NEON_DIRECT_URL` secret held an outdated `neondb_owner` password (Postgres error 28P01, which Prisma reported as P1001). After the secret was updated, the migrations were applied. `/api/health` now returns `{"status":"ok","database":"ok","schema":"current"}`. The original finding follows.

The production database is missing at least the newest migration (`20261120091000_database_file_storage`). `/api/health` reports `schema: "behind"`.

The Vercel build does not run migrations. They are applied only by the manual GitHub workflow **Apply database migrations to Neon** (`.github/workflows/migrate-neon.yml`). Until it is run:

- any page or action that reads tables or columns added by unapplied migrations fails with the generic error page;
- on Vercel, every upload stores its bytes in the `StoredObject` table that this migration creates, so uploads currently fail.

Running that workflow is the owner's decision; it changes production. It is safe to repeat: `prisma migrate deploy` only applies pending, committed migrations.

## 3. Technology stack (from `package.json` and the lockfile)

| Layer | Implementation |
|---|---|
| Framework | Next.js 16.4 App Router, React 19.2, TypeScript 5.9; Server Components plus Server Actions (no Pages Router) |
| Styling | Plain CSS in `app/globals.css`. **Tailwind is not installed**, although the Stage 2 brief lists it. |
| Auth | next-auth v5 beta: credentials (bcrypt) and Google; JWT sessions, 8-hour maximum age; session fingerprinting (`src/server/session-fingerprint.ts`) |
| Database | Neon PostgreSQL through Prisma 7.10 with `@prisma/adapter-pg` (node-postgres pool). 82 models, 13 migrations. |
| Validation | Zod 4 |
| Email | nodemailer over SMTP (`src/server/email.ts`) |
| AI | One OpenAI-compatible HTTP call in `src/server/scope-service.ts`. Defaults to Gemini (`gemini-3.8-flash` with fallbacks); configured by `AI_PROVIDER`, `AI_API_BASE_URL`, `AI_MODEL` and `AI_API_KEY`. |
| Payments | Provider boundary in `src/server/payment-providers.ts`. Paga (Sandbox) is used for virtual accounts, NGN payouts, USD collections and compensation transfers; a mock adapter covers simulation. Live Paga is disabled. |
| Hosting | Vercel (functions in `iad1`); one daily Vercel Cron job. A `Dockerfile` and `docker-compose.yml` also exist for self-hosting. |
| CI/CD | Vercel builds from GitHub. Two manual GitHub workflows: initialise the Neon database, and apply migrations. |

## 4. Application inventory

- 50 pages, 11 route handlers, 28 Server Action modules with 90 exported actions, and 31 server modules with 10 test files.
- There is no `middleware.ts` or `proxy.ts`. Access is enforced in each page and action through `requireUser()` (`src/server/access.ts`), plus domain checks in `src/server/permissions.ts`, `project-access.ts` and `file-access.ts`.

Route handlers:

| Route | Purpose | Protection |
|---|---|---|
| `/api/auth/[...nextauth]` | next-auth | next-auth |
| `/api/files/[fileId]` | Private file download | Session, then the `canAccessFile` policy |
| `/api/health` | Database reachability and schema status | Public; returns no data |
| `/api/jobs/notifications` | Task reminders and pending notification emails | `CRON_SECRET` or `JOB_SECRET` bearer token, timing-safe comparison |
| `/api/webhooks/paga/{accounts,payouts,usd}` | Paga callbacks | Paga hash verification; idempotent ledger keys |
| `/api/webhooks/payments` | Generic provider webhook | HMAC; `PaymentWebhookEvent` deduplication |
| `/api/webhooks/attribution` | Campaign sales events | Shared secret; disabled unless `ATTRIBUTION_LIVE_ENABLED` is set |

## 5. Workflow trace: entry point to dependencies

| Workflow | UI entry | Handler | Domain logic | Data | External |
|---|---|---|---|---|---|
| Register / sign in | `/register`, `/sign-in` | `app/register/actions.ts`, `auth.ts` | `rate-limit.ts`, `policies.ts` | User, VerificationToken, RateLimitBucket | SMTP, Google OAuth, Paga account setup run in `after()` |
| Brief and AI plan | `/workspace/projects/new` | `app/workspace/actions.ts` | `scoping.ts`, `scope-service.ts` | Project, ProjectBrief, Workstream | Gemini (OpenAI-compatible API) |
| Talent search and shortlist | `/workspace/talent` | `talent/actions.ts` | `matching.ts`, `permissions.ts` | ProfessionalProfile, TalentShortlist | — |
| Proposal → agreement | project pages | `engagements/actions.ts` | `workflow.ts` | Proposal, Agreement, AgreementVersion | — |
| Milestone delivery and approval | project page | `projects/delivery-actions.ts` | `workflow.ts`, `paga-compensation.ts` | Milestone, Submission, CompensationObligation, LedgerEntry | Paga transfer after commit |
| Files | delivery, trust, portfolio and dispute forms | `storeUpload()` in each action | `storage.ts`, `file-access.ts` | FileAsset, StoredObject | — |
| Campaigns | `/workspace/campaigns` | `campaigns/actions.ts` | `campaigns.ts`, `attribution.ts` | Campaign*, CompensationObligation | Paga transfer; attribution webhook |
| Withdrawals | `/workspace/earnings` | `earnings/actions.ts`, finance actions | `paga-payouts.ts` | WithdrawalRequest, PagaPayout, PagaAccountLedgerEntry | Paga |
| Notifications | every domain | `notify()` inside transactions | `notifications.ts`, `notification-rules.ts` | Notification (`emailedAt`) | SMTP, through `after()` and the daily cron |

## 6. Data storage

- **Neon PostgreSQL** holds every record and, on Vercel, also the uploaded file bytes (`StoredObject.bytes`, `bytea`).
- **There is no Vercel Blob integration.** `@vercel/blob` is not a dependency, no `BLOB_*` variable is read, and no upload path calls it. The Stage 2 brief assumed Vercel Blob; the storage analysis therefore starts from database-backed files.
- The `OBJECT_STORAGE_*` variables in `.env.example` are placeholders; no code reads them.
- The storage adapter (`src/server/storage.ts`) has three methods (`put`, `get` and `remove`) and two drivers: `database` (the default on Vercel) and `local` disk (the default for Docker).
- Uploads arrive through Server Actions and are capped at 4 MB on Vercel, below Vercel's 4.5 MB request-body limit.
- Validation covers the allowed MIME type, a matching extension and a magic-byte signature, and text uploads are rejected if they contain binary data. There is no malware scanning.
- `FileAsset` records the owner, purpose, storage key, original name, content type, size, SHA-256 and the related entity. Every download goes through `/api/files/[id]`, which checks access with `canAccessFile`.

## 7. Background work

| Mechanism | Used for | Durability |
|---|---|---|
| `after()` (runs after the response, in the same function invocation) | Notification emails, account emails, Paga account provisioning, starting a Paga transfer after a webhook | Not durable. A failure is logged and not retried, except for notification emails (below). |
| `Notification.emailedAt` and the daily cron | Re-sends notification emails that were not delivered | Durable since 1 Dec 2026: the notification row acts as an outbox for email. A failed send releases its claim and is retried for 3 days; before this fix it was lost. |
| Vercel Cron `0 7 * * *` → `/api/jobs/notifications` | Task-deadline reminders, the email backlog | Daily. Vercel Hobby allows only daily crons; Pro allows per-minute. |
| Webhook handlers | Paga account credits, payouts, USD collections | Idempotent on provider IDs and references |

There is no queue, no general job table and no retry policy beyond the above.

## 8. AI and automation

- AI is one capability family in `scope-service.ts`: brief scoping, brainstorming and profile enhancement. Output is validated against the Zod schema `scopePlanSchema`, and a deterministic rules engine (`RULES_V1`) is used when the AI call fails. The prompt version is recorded (`kintovo-scope-v2`).
- AI requests are not logged and their cost is not tracked.
- **n8n is not integrated with Kintovo.** Nothing in the repository calls it, and the connected n8n instance has no Kintovo workflows. "Claude connected to n8n through MCP" describes the owner's tooling, not part of the product.

## 9. Observability

- `instrumentation.ts` logs every unhandled request error as a JSON `request_failed` event with the error digest, route, request ID and Prisma code.
- `/api/health` reports database and schema status.
- Audit trail: the `AuditLog` table, written inside the same transaction as each consequential change.
- Missing: error alerting, uptime monitoring, log retention beyond Vercel's default, and database performance insight.

## 10. What is sound and should stay

- The modular monolith: domain logic lives in `src/server/*`, and pages and actions stay thin.
- Server-side authorisation on every action, with a central file-access policy.
- Financial state changes run in transactions with optimistic guards (`updateMany` on the expected status) and idempotency keys (`LedgerEntry @@unique([obligationId, kind, providerEventId])`, Paga references, `PaymentWebhookEvent @@unique([provider, eventId])`).
- Integer amounts in minor units for Paga (`BigInt amountMinor`), with FX source fields recorded on ledger entries.
- A provider-neutral payment interface that refuses unapproved operations (`ProviderNotApprovedError`).
- Foreign-key indexes (migration `20261120090000`).

## 11. Weaknesses found

Each is analysed in the document named in brackets.

1. File bytes stored in Postgres: database storage cost, PITR history growth, a 4 MB cap, and every download running a function [storage-architecture.md].
2. Side effects in `after()` have no retry: provisioning, transfers and account emails [background-processing.md].
3. Migrations are manual and were found behind in production [migration-roadmap.md].
4. No alerting, no backup-restore test, no AI cost tracking [observability-and-recovery.md].
5. Compensation amounts use `Int` major units while Paga uses `BigInt` minor units, and there is no ledger that is independent of a provider [payment-readiness.md].
6. The project detail page loads all related history at once [database-architecture.md].
