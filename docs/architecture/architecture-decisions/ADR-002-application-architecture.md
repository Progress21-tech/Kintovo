# ADR-002: Application architecture

**Status:** Proposed. This keeps the current architecture.

- **Current situation.** One Next.js 16 App Router app with 50 pages, 90 Server Actions and 11 route handlers. Domain logic sits in 31 `src/server` modules. One database.
- **Problem.** The brief asks whether the platform should be split for scale.
- **Options considered.** Modular monolith; a separate backend API service; microservices per domain.
- **Evidence.**
  - Domain logic is already separated from the UI and unit-tested.
  - The scenarios up to 10,000 active users show no component with an independent scaling need (`scalability-assessment.md`).
  - Vercel scales functions automatically.
- **Recommendation.** Keep the modular monolith, and enforce module boundaries (`domain-boundaries.md`).
- **Reason.**
  - Transactions across domains (agreement → obligation → ledger → notification) stay atomic.
  - One deploy.
  - The smallest operational load for a small team.
- **Trade-offs.**
  - Scaling is coupled across domains.
  - Boundary discipline relies on review and tests rather than network isolation.
- **Cost.** None added.
- **Security.** One permission layer to audit. There are no internal service credentials to manage.
- **Migration.** None.
- **Reversal.** Any domain with a clean module interface can later be extracted behind the same function signatures.
