# ADR-004: Background processing

**Status:** Proposed.

- **Current situation.**
  - `after()` callbacks handle emails, Paga provisioning and transfer starts.
  - A daily Vercel Cron job.
  - Notification rows act as a durable email outbox.
- **Problem.** Side effects that fail are logged and never retried, for example a user left without a Paga wallet. The daily cron is too coarse for reconciliation.
- **Options considered.**
  - Keep `after()`.
  - A Postgres outbox with a cron-triggered runner.
  - A hosted queue (Upstash QStash, Inngest).
  - Redis with BullMQ on a worker.
- **Evidence.** `background-processing.md` §1. The expected volume is under 100k jobs a month at 10,000 users.
- **Recommendation.**
  - An `OutboxEvent` table written inside domain transactions.
  - Claimed with `FOR UPDATE SKIP LOCKED`.
  - Exponential backoff, with a dead letter after 6 attempts.
  - Triggered by `after()`, by a 5-minute Vercel Cron (Pro), and by n8n as a backup.
- **Reason.**
  - Events commit atomically with the state change.
  - No new infrastructure.
  - Idempotent handlers reuse the existing provider references, so retries cannot duplicate payments.
- **Trade-offs.**
  - Latency of up to the cron interval if `after()` fails.
  - Postgres carries the queue load (negligible at the projected volumes).
- **Cost.** Vercel Pro for frequent crons.
- **Security.** The job route is protected by `CRON_SECRET`.
- **Migration.** Additive table. Move side effects one at a time.
- **Reversal.** Handlers are plain functions and can be called inline again.
