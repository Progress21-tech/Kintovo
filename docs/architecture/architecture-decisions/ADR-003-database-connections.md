# ADR-003: Database connection model

**Status:** Proposed.

- **Current situation.**
  - Runtime: Prisma with node-postgres, using `DATABASE_URL` (documented as pooled).
  - Migrations: `DIRECT_URL`.
  - One role for everything.
  - Whether production uses the pooled host is not verified.
- **Problem.** Serverless concurrency can exhaust direct connections. A single role lets the app alter the schema.
- **Options considered.**
  - Direct connections.
  - The Neon pooled endpoint.
  - The Neon serverless driver over HTTP or WebSockets.
  - Prisma Accelerate.
- **Evidence.** The code already supports a pooled runtime URL and a direct migration URL, and pool size can be capped with `DATABASE_POOL_MAX`.
- **Recommendation.**
  - Pooled endpoint for the app, with `DATABASE_POOL_MAX` of 1–3 on Vercel.
  - Direct endpoint for migrations.
  - Separate `kintovo_app`, `kintovo_migrator` and an optional `kintovo_readonly` role.
  - Keep Neon in its current region.
- **Reason.**
  - It works with interactive transactions as used today.
  - No new dependency.
  - Least privilege.
- **Trade-offs.**
  - Transaction-mode pooling forbids session state; the app uses none.
  - Role setup is a one-time manual task.
- **Cost.** None.
- **Security.** A leaked app credential cannot drop or alter tables.
- **Migration.** Test the new roles and URL on a Neon branch with a preview deployment, then update the Vercel variables (approval needed).
- **Reversal.** Restore the previous variable values.
