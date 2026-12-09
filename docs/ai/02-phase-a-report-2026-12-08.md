# AI Phase A, 8 December 2026

This branch implements the hardening phase of the [AI integration audit](01-ai-integration-audit-2026-12-07.md). The USD funding containment is on the base branch. The founder deferred the historical Paga check, which remains open with zero local credits reported. This branch ships the AI changes for review. Phase B starts after founder approval.

## What changed

| Audit item | Implementation and evidence |
|---|---|
| H2, protect the brief | Kintovo commits the draft and editable rules-based workstreams together before it calls Gemini. Invalid optional brainstorming context cannot block the save. An AI failure, rejection or usage limit leaves the draft accessible with the local plan. The AI upgrade checks that the draft is still unmodified and editable, and applies the entire plan in one transaction. [Brief action](../../app/workspace/actions.ts), [Persistence and upgrade](../../src/server/project-draft.ts), [Project status notice](../../app/workspace/projects/%5BprojectId%5D/page.tsx) |
| M3, bound model calls | Each Gemini attempt has at most 18 seconds within a shared 40-second budget for model calls and fallback decisions. The abort signal also covers reading the provider response. A missing budget stops further attempts. [Gemini service](../../src/server/scope-service.ts) |
| M1, usage records and limits | The separate additive migration creates `AiRequest`. Records track account/workspace IDs, feature, model, prompt version, outcome, latency and token counts when returned. Every outbound model attempt, including a fallback, reserves quota. Limits default to 30 per user and 300 platform-wide per UTC day. A short PostgreSQL transaction serialises reservations, and failed or interrupted attempts still count. Admin sees aggregates by feature, model and outcome. [Migration](../../prisma/migrations/20261208113000_ai_request_usage/migration.sql), [Usage reservation](../../src/server/ai-usage.ts), [Admin console](../../app/workspace/admin/page.tsx) |
| Configurable fallback and strict output | Only the Google Gemini chat endpoint is accepted. Fallback models come from `AI_FALLBACK_MODELS`, with an empty default. The final plan, workstream, brainstorm and profile suggestion schemas reject unexpected fields. Advisory output can change only the plan draft or a profile suggestion the person chooses to use. [Gemini service](../../src/server/scope-service.ts), [Workstream schema](../../src/server/scoping.ts) |
| H1, access and consent | The app defaults to named test accounts unless the operator records paid-project confirmation. Server-side consent is now required for brainstorming as well as brief generation and profile suggestions. The Privacy Notice describes Gemini and the metadata recorded. The version changed to `2026-12-08.1` and existing users will be asked to accept the update. [Brainstorm action](../../app/workspace/actions.ts), [Profile actions](../../app/workspace/profile/actions.ts), [Privacy Notice](../../app/%28marketing%29/privacy/page.tsx) |

User text and client-provided conversation are delimited as untrusted data. Requests omit structured budgets, account email, internal account identifiers and provider payment or identity records. Free-text filtering removes recognised contact and sensitive patterns before a request. Free text cannot be guaranteed free of every confidential detail, so use synthetic input during the pilot. Prompt and response content is excluded from usage records and AI application logs. Phase B will replace client-supplied conversation history with server-side scoping state. [Prompt construction](../../src/server/scope-service.ts)

## Verification

| Check | Result |
|---|---|
| `npm test` | 189 passed across 36 suites, zero failures or skips. |
| `npx tsc --noEmit` | Passed. |
| `npx eslint .` | Zero errors and nine existing warnings. |
| `npx next build` | Production build passed. |
| Migration check against `main` and `origin/main` | Both passed across 21 migrations. All 21 applied to a fresh local database, and Prisma reported no schema drift. |
| Local Chromium | Verified that the saved brief keeps its editable workstreams after a Gemini 503 and at the daily limit. The profile coach appeared only for a listed tester. Admin showed one failed provider attempt, and the second brief made no provider call. |

The in-process provider fixtures cover a successful typed response, malformed JSON, invalid plan shape and extra keys, 429 fallback, timeout, the shared time budget, denied access, quota races, durable failure recovery and preserving a submitted brief. The local browser checks used a mocked Gemini failure and a disposable database. No provider request reached Gemini, no real personal data was sent, no live payment keys were used and no real money moved. [Regression tests](../../src/server/scope-service.test.ts)

## Founder review and configuration

- Keep `AI_PAID_PROJECT_CONFIRMED=false` during the pilot. Set `AI_TESTER_EMAILS` to explicitly approved synthetic test accounts and configure the server-only `AI_API_KEY`. Confirm which Gemini models are available before setting `AI_MODEL` and the optional `AI_FALLBACK_MODELS`. Wider access requires checking the key's billing-enabled Google Cloud project, current terms and data settings. Kintovo cannot independently verify that operator decision. [Configuration](../production-environment.md), [Google's Gemini API terms](https://ai.google.dev/gemini-api/terms)
- Review the daily attempt defaults before rollout. These limits cap requests, and the Admin table reports token usage where available. A provider billing alert is still needed for monetary spend visibility. [Usage code](../../src/server/ai-usage.ts)
- Merge the Phase A branch only after review. Keep the Paga USD path paused and revisit historical reconciliation separately. Approve Phase B separately when ready. [USD reconciliation runbook](../paga-sandbox.md#usd-wallet-funding-is-paused)
