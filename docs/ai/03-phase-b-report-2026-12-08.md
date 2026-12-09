# AI Phase B, 8 December 2026

Phase B implements structured project planning from the [AI integration audit](01-ai-integration-audit-2026-12-07.md#h-roadmap). It builds on the Phase A branch at `0f7f204`. Review Phase A first, then review this branch against Phase A or against `main` once Phase A is merged.

## Buyer workflow

1. Save a project brief and open **Clarify and plan**. The planner starts from the saved objective and workstreams. It can be used with the rules-based starting plan alone.
2. Save answers to the brief's questions and any planning notes. The brief stores question–answer pairs, while a server-built summary captures the latest clarifications. Gemini receives persisted context and the latest explicit answers take precedence. [Planning page](../../app/workspace/projects/%5BprojectId%5D/plan/page.tsx), [Planning persistence](../../src/server/project-planning.ts)
3. Edit the overview, workstreams and their capabilities, roles, deliverables, acceptance criteria, milestone sequence and risks. Each deliverable has one responsible role and appears in one milestone. Dependencies resolve to earlier items, and dependent workstreams cannot deliver ahead of their prerequisites. Dates are optional. Gemini can use the brief deadline or retain a date already saved by the buyer. [Editor](../../app/workspace/projects/%5BprojectId%5D/plan/PlanningForms.tsx), [Validation](../../src/server/project-plan-schema.ts)
4. An eligible buyer can explicitly consent to a Gemini draft of the whole plan or one section. Section regeneration retains the saved versions of the other sections and validates the result as a whole. Edits and AI drafts become separate versions. If Gemini fails, the current plan stays available. Earlier versions are available from the history. [Gemini planning prompts](../../src/server/project-plan-ai.ts), [Gemini limits and logging](../../src/server/gemini.ts)
5. Approve a saved version to publish workstreams and planning milestones to the project. Approval is atomic, protected against stale requests, and leaves the brief in draft for human submission. The planning milestones are unassigned and have zero payable amount. The database restricts them to their planning status, and delivery, disputes and project completion use contracted milestones. [Conversion](../../src/server/project-planning.ts), [Database guard](../../prisma/migrations/20261208142000_structured_project_planning/migration.sql), [Delivery actions](../../app/workspace/projects/delivery-actions.ts)

## Checks

| Check | Result |
|---|---|
| `npm test` | 195 passed across 37 suites, zero failures or skips. |
| `npx tsc --noEmit` | Passed. |
| `npx eslint .` | Zero errors and nine existing warnings. |
| `npx next build` | Passed. The production build includes the new project planning route. |
| `node scripts/check-migrations.mjs main` and `node scripts/check-migrations.mjs origin/main` | Both passed across 22 migrations. |
| `npx prisma migrate deploy` and `npx prisma migrate diff --from-schema prisma/schema.prisma --to-config-datasource --exit-code` | All 22 applied to a clean local database. No schema difference detected. |
| Local Chromium with mocked Gemini | At 390 px, a buyer saved a brief, resumed clarifications after reload, edited acceptance criteria, regenerated just the overview, recovered from a 503, approved the plan and opened an earlier version. A user outside the organisation saw the not-found page. Admin showed both model attempts. The latest approved browser fixture had one planning milestone, a zero payable total and zero funding records. |

The 12 fictional briefs cover campus, retail, localisation, creator work, accessibility, operations and research. Their reference responses pass five checks each for objective alignment, acceptance evidence, role responsibility, milestone coverage with grounded timing, and an actionable risk. Each reference scored 5/5. Recorded mock latency was 0–1 ms, with 150 prompt tokens and 95 completion tokens supplied by each fixture. These measurements use the same telemetry table as Gemini. This verifies the planner, rubric and telemetry with expected outputs. Live Gemini quality, latency and spend are unverified. [Evaluation set](../../src/server/project-plan-examples.ts), [Evaluation and regression tests](../../src/server/project-planning.test.ts)

## Pilot and rollout

- **High, provider data terms.** Keep `AI_PAID_PROJECT_CONFIRMED=false` and use approved `AI_TESTER_EMAILS` with synthetic input until the operator verifies the key's billing-enabled Google Cloud project and data terms. Free-text filtering covers recognised patterns, so pilot input must omit confidential details. The Privacy Notice now explicitly covers clarification and plan text. Existing users will be asked to accept version `2026-12-08.2`. [Environment setup](../production-environment.md), [Privacy Notice](../../app/%28marketing%29/privacy/page.tsx)
- **Medium, model quality.** Run the synthetic brief set against the actual configured Gemini model before a wider rollout. Use the five rubric checks above and compare observed latency and token counts with the pilot's usage goals. The implementation uses the Phase A daily caps, tester gate and shared time budget. [Evaluation set](../../src/server/project-plan-examples.ts), [Usage controls](../../src/server/ai-usage.ts)
- Apply the additive migrations through the production **Apply database migrations to Neon** GitHub workflow and check for `schema: "current"` in the deployment health endpoint. The Phase B migration is in its own commit. [Schema health](../../src/server/schema-status.ts), [Migration workflow](../../.github/workflows/migrate-neon.yml)

No real-money actions or live provider traffic were used for Phase B verification. The payment reconciliation remains deferred and Phase C awaits approval.
