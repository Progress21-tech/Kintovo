# Background processing and events

## 1. What runs outside requests today

| Work | Trigger | Mechanism | On failure |
|---|---|---|---|
| Notification emails | `scheduleNotificationEmails()` after an action | `after()` in the same invocation | Row stays `emailedAt = null` and the cron retries it for 3 days. **Durable since 1 Dec 2026.** Before that fix, a row was stamped before sending, so an SMTP failure lost the email. |
| Account emails (verify, reset) | Register, forgot-password | `after()` | Logged only. The user can request again. |
| Paga virtual-account provisioning | Registration, organisation creation | `after()` | Logged only. **Not retried.** The account has no Paga wallet until someone acts. |
| Paga compensation transfer | Milestone approval, published campaign content, bonus approval | Awaited after the transaction | The obligation stays `PENDING`. Finance can reconcile manually. |
| Paga payout start after an account credit | Webhook | `after()` | Not retried automatically. Finance reconciles. |
| Task reminders and the email backlog | Vercel Cron, daily at 07:00 UTC | `/api/jobs/notifications` | Next day |

The transactional writes are correct: state, ledger and audit records commit together. The weak point is that side effects started from `after()` are lost if the function ends or the provider is down, and nothing retries them.

## 2. Transactional outbox and job runner (implemented 1 December 2026)

**Status: built.** Files:
- `src/server/outbox.ts`: enqueue, claim with `FOR UPDATE SKIP LOCKED`, retries, DEAD after 6 attempts.
- `src/server/outbox-handlers.ts`: Paga handlers and the recovery sweep.
- `app/api/jobs/outbox`: the job runner, scheduled daily in `vercel.json`. On Vercel Pro, change it to every 5 minutes (`*/5 * * * *`).
- The System health check "Background queue", with a **Retry** button for tasks that gave up.

Moved to the outbox:
- Paga account provisioning, queued inside the registration and organisation transactions;
- compensation transfers, queued inside the transaction that creates the obligation and attempted immediately;
- the bank payout start after a charge callback;
- the USD collection top-up.

Account emails were deliberately **not** moved: queuing them would store raw verification and reset tokens in the database, and users can request a new email. Scheduled payout *status* reconciliation is not automatic either, because it can retry charges. Finance runs it from Finance operations, and System health flags stuck payouts.

The original design follows.

A single table holds both events and jobs:

```prisma
model OutboxEvent {
  id            String    @id @default(cuid())
  type          String    // e.g. "milestone.approved", "user.registered", "file.uploaded"
  aggregateType String
  aggregateId   String
  payload       Json
  idempotencyKey String   @unique   // e.g. "paga.provision:user:<id>"
  status        String    @default("PENDING") // PENDING | PROCESSING | DONE | FAILED | DEAD
  attempts      Int       @default(0)
  runAfter      DateTime  @default(now())
  lockedUntil   DateTime?
  lastError     String?
  createdAt     DateTime  @default(now())
  processedAt   DateTime?
  @@index([status, runAfter])
}
```

1. Domain code writes `OutboxEvent` rows **inside the same transaction** as the state change. If the transaction rolls back, there is no event.
2. A job route (`/api/jobs/outbox`, protected like the existing job route) claims a batch with `UPDATE … WHERE status='PENDING' AND runAfter<=now() … FOR UPDATE SKIP LOCKED` and sets `lockedUntil`. It then runs each handler.
3. Handlers are idempotent. They reuse provider references that already exist (Paga references, `LedgerEntry` keys), so a retry cannot pay twice.
4. On failure, `attempts` goes up and `runAfter` is set to now plus a backoff (1 min, 5 min, 30 min, 2 h, 12 h). After 6 attempts the status becomes `DEAD` and an alert is raised.
5. The runner is triggered three ways:
   - by Vercel Cron every 5 minutes (needs **Vercel Pro**; Hobby allows only daily crons);
   - by `after()` right after the request, so normal latency stays low;
   - by n8n's scheduler as a backup trigger.

Moving work to the outbox, in order:

1. Paga account provisioning.
2. The Paga transfer after approval.
3. Account emails.
4. File scanning.
5. Scheduled reconciliation.
6. Events for n8n.

Notification emails already use the `Notification` table as their outbox and can stay as they are.

### Why not Redis or a hosted queue now

Postgres with `SKIP LOCKED` handles thousands of jobs per minute, which is far above any scenario in `scalability-assessment.md`. It adds no infrastructure, and the events commit atomically with the data. A hosted queue (for example Upstash QStash) becomes worth it only if jobs need sub-minute scheduling without Vercel Pro, or if volume passes about 100k jobs per day. ADR-004 records this.

## 3. Workloads that should run in the background

| Workload | Today | Target |
|---|---|---|
| Email notifications | `after()` and the daily cron | Unchanged (durable since the 1 Dec 2026 fix). Run the cron every 5 minutes on Pro. |
| AI brief analysis | Synchronous in the request, with the rules fallback | Keep synchronous for interactive brainstorming (the user waits). Move long analyses, such as portfolio extraction, to jobs. |
| Portfolio extraction | Not built | Job |
| Campaign report generation | Report pages query live data | Scheduled snapshot job once volume requires |
| File scanning | Not built | Job on `file.uploaded` |
| File migration | Not built | One-off resumable script (storage doc) |
| Payment reconciliation | Manual buttons | Scheduled job every 15 minutes for pending Paga transfers and payouts, plus a daily ledger check |
| Webhook processing | Inline, idempotent | Keep inline for verification and recording. Move follow-up work (for example starting a payout) to the outbox. |
| Scheduled reminders | Daily cron | Outbox job runner |
| Project summaries, periodic reports | Not built | n8n workflows fed by outbox events |
