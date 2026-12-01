# ADR-008: Monitoring strategy

**Status:** Accepted and built (1 Dec 2026). The owner still needs to add the Sentry DSN and set up the uptime monitor (`docs/monitoring-setup.md`).

- **Current situation.**
  - Structured `request_failed` logs.
  - `/api/health`.
  - No alerts, no uptime checks, no tested restore.
- **Problem.** Failures are discovered by users. A missed production migration went unnoticed.
- **Options considered.**
  - Vercel logs only.
  - Sentry plus an uptime checker.
  - A full observability suite (Datadog, Grafana Cloud).
- **Evidence.** `observability-and-recovery.md` §1.
- **Recommendation.**
  - Sentry for errors and traces.
  - One uptime checker on `/api/health`.
  - Business monitors built from Kintovo's tables, on a staff page and in a daily digest.
  - Quarterly restore tests on a Neon branch.
- **Reason.**
  - It covers errors, availability and money flows with two vendors and free or low tiers.
  - No overlapping tools.
- **Trade-offs.** Log retention stays at Vercel's default unless a drain is added later.
- **Cost.** $0–30 a month at early scale (estimate; verify the vendors' pricing).
- **Security.**
  - Scrub personal data in Sentry (`sendDefaultPii: false`).
  - Do not send request bodies.
- **Migration.** Additive.
- **Reversal.** Remove the SDK and checks.
