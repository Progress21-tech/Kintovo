# Kintovo AI integration audit (7 December 2026)

**Scope:** an audit of the existing Gemini integration, following the founder's brief "AI Integration Audit, Architecture Review and Enhancement Plan".

**Code state:** `main` at `0f273ac`.

**No application code, schema, migration or configuration was changed.** Every file named below was opened and read.

**Baseline:** checks run on 6 December 2026 against the commits merged as `0f273ac`. The only change since is the trust-review card (`82b5065`), which touches no AI code.

| Check | Result |
|---|---|
| `tsc --noEmit` | 0 errors |
| `eslint` | 0 errors, 4 pre-existing warnings (none in AI code) |
| `npm test` | 167/167 passed. **Only one test touches AI-adjacent code** (the rules-based fallback); none exercises the Gemini service. |
| `next build` | Succeeded |

**Not verifiable from the code:**
- whether `AI_API_KEY` is set in Vercel Production;
- whether the model ids below exist on Google's API;
- current Gemini quota and spend.

The founder reports the integration works; the code is consistent with that.

---

## A. Executive summary

**Verdict: a partially developed AI feature with a sound core, not a mature one.**

What exists is a careful, small integration:
- one server-side service (`src/server/scope-service.ts`, 231 lines);
- Gemini called through Google's OpenAI-compatible endpoint with plain `fetch` (no SDK);
- JSON output mode, Zod validation of every response, consent before any data is sent, a per-user rate limit, an 18-second timeout and model fallback;
- an always-available rules-based fallback.

It powers three features:
1. **Project scoping:** a brainstorm chat plus a final plan generated when the brief is saved.
2. **Specialist profile writing coach.**
3. **Creator profile writing coach.**

The gap is **depth, not safety**:
- The generated plan is only *workstreams*. Each has free-text lists of roles, deliverables and dependencies, with no milestones, acceptance criteria, role details or validated links between items.
- The conversation is not saved.
- There is no plan versioning or per-section regeneration, and no usage or cost tracking.
- There is no test of the AI path, and no evaluation set.

Two findings deserve attention before wider use:
- **H1:** the free-tier data terms.
- **H2:** a failed AI call can lose the business's typed brief.

## B. Inventory

| Component | Location | Responsibility | Assessment |
|---|---|---|---|
| Gemini configuration | `src/server/scope-service.ts` (`providerConfig`, defaults); `.env.example` lines 34–39; `docs/production-environment.md` | Provider, endpoint, model and key from env (`AI_PROVIDER`, `AI_API_BASE_URL`, `AI_MODEL`, `AI_API_KEY`); the default model is `gemini-3.8-flash` | Good: server-only, configurable. **But** the fallback models (`gemini-3.6-flash`, `gemini-3.1-flash-lite`) are hard-coded in `requestStructuredResponse`, not configurable. |
| AI service (HTTP) | `scope-service.ts` `requestSingleModel`, `requestStructuredResponse` | `fetch` with `response_format: json_object`, `max_tokens` 5000, 18 s timeout; errors mapped to 8 codes; fallback to the next model on 429, 5xx or timeout | Solid and simple. Logs record the outcome only (no content). No token or latency capture. |
| Prompt construction | `scope-service.ts` `planningInstructions` and per-feature system prompts; `briefContext` | One shared planning instruction plus feature-specific additions; the brief is sent as JSON in a user message; the conversation is capped at the last 10–12 messages | Good guard-rails: untrusted-data clause, no invented facts or hiring decisions, assumptions visible. Versioned as one string (`kintovo-scope-v2`). No Kintovo or Nigeria product context beyond the brief. |
| Response validation | `scope-service.ts` `scopePlanSchema`, `conversationOutputSchema`, profile schemas; `src/server/scoping.ts` `scopeSuggestionSchema` | Zod: lengths, counts, required fields; `.strict()` on profile schemas | Good for shape. **No relationship validation** (dependencies and roles are free strings). The scope schemas are not `.strict()`. |
| Rules fallback | `src/server/scoping.ts` `suggestWorkstreams`, `buildScopePlan` | Keyword rules produce workstreams and questions when AI is off | Useful and explainable; deterministic; the only tested part. |
| Server actions | `app/workspace/actions.ts` `createProjectBrief`, `brainstormScopePlan`, `saveWorkstreamEdits`; `app/workspace/profile/actions.ts` (two enhancement actions) | Auth, organisation role check, `NEW_PROJECTS_ENABLED` flag, consent, rate limit (`allowAiRequest`: 30/hour/user), persistence in one transaction | Authorisation is correct. The rate limit is shared across all AI features. No daily or global cap. |
| Frontend | `app/workspace/projects/new/BriefForm.tsx`, `ScopeBrainstorm.tsx`; `app/workspace/projects/[projectId]/PlanEditor.tsx` and page; `app/workspace/profile/ProfileForm.tsx` | Consent checkbox; collapsible brainstorm chat; draft plan preview; editable workstreams after saving; profile "Improve with AI" | Clear and consented. Chat state lives only in the browser (lost on refresh). The editor edits workstreams only. |
| Database | `prisma/schema.prisma`: `ProjectBrief.scopeQuestions`, `scopeAssumptions`, `scopeGeneratedBy`, `scopePromptVersion`; `Workstream` (name, description, capabilities, recommendedRoles, deliverables, dependencies, assumptions, rationale, source, status) | Stores the final plan and its source and prompt version | Minimal and adequate for v1. No conversation, plan versions, milestones, roles or usage records. |
| Usage tracking | none | — | Missing: tokens, latency, cost and per-feature counts are not recorded. |
| Tests | `src/server/scoping.test.ts` (rules only); `scripts/e2e-browser-journey.mjs` unticks AI | — | No test of the AI service, validation failures or the actions. No evaluation set. |

## C. Feature assessment

| Feature | Works | Incomplete / unreliable / missing |
|---|---|---|
| **Scope brainstorm chat** (`brainstormScopePlan`) | Reads the whole brief; asks at most one clarifying question per turn; returns a reply plus a provisional plan each turn; validated; rate-limited | Conversation not saved (lost on refresh or navigation); the client sends the history and "current plan" itself, so they can be altered (affects only that user's own output); answers to questions aren't kept as structured facts |
| **Final plan on save** (`createProjectBrief` with AI) | Second call drafts the final plan from the brief, the conversation and the provisional plan; saved atomically with the brief | **On any AI failure the brief is not saved (H2)**; plan structure is workstreams only (no milestones, acceptance criteria, role detail, sequencing or timeline); questions are saved but there's no way to answer them; no versioning; no per-section regeneration |
| **Plan editing** (`PlanEditor`, `saveWorkstreamEdits`) | Business can edit, add and remove workstreams while in draft; locked after submission | Can't edit questions or assumptions; can't regenerate a section; no history of AI vs edited versions beyond the `source` field |
| **Profile writing coach** (specialist and creator) | Consent; "never invent" instructions; strict schemas; suggestions only (nothing saved automatically) | Fine for v1 |
| **Talent recommendations** | — | Not implemented (talent search is database filters only) |
| **Workspace assistance** | — | Not implemented |

## D. Architecture

**Today:** browser form → server action (authorisation, consent, rate limit) → `scope-service.ts` (prompt + HTTP to Gemini + Zod) → server action saves `ProjectBrief` + `Workstream` rows in one transaction → the project page shows the plan and `PlanEditor`.

The separation the brief asks for mostly exists already:
1. **Application-facing actions:** `actions.ts`.
2. **Provider integration:** `requestSingleModel`.
3. **Prompt construction:** the inline strings in `scope-service.ts`.
4. **Validation:** the Zod schemas.
5. **Persistence:** the actions.

**Justified changes:**
1. **Split `scope-service.ts`** into `ai/provider.ts` (HTTP, models, errors, usage capture), `ai/prompts/*` (versioned prompt per feature) and feature modules. Only worth doing together with Phase B, when the scoping prompt grows.
2. **Make the fallback model list configurable** (`AI_FALLBACK_MODELS`).
3. **Add a small `AiRequest` record** (feature, user, model, prompt version, latency, token counts, outcome; never the content). This is the base for cost tracking, quotas and evaluation.

**Not recommended:**
- an SDK (plain `fetch` to the compatible endpoint is fine);
- a second provider;
- an abstraction layer for multiple providers.

## E. Security and privacy findings

| # | Severity | Finding | Recommendation |
|---|---|---|---|
| **H1** | **High** | **Free-tier data terms.** The configuration and docs describe Gemini's *free tier*. Google's terms for unpaid Gemini API use allow submitted content to be used to improve its products and reviewed by people. Kintovo sends business plans and objectives, which are confidential to the business. (I could not check the current wording from here; verify on Google's terms page.) | Before real businesses use AI: move the key to a **paid (billing-enabled) Google Cloud project**, whose terms exclude training on content. Update the Privacy Notice's AI line accordingly. Until then, keep AI to test accounts. |
| **H2** | **High (data loss / UX)** | If the AI call fails at save, `createProjectBrief` returns an error **without saving the brief**. React 19 resets uncontrolled form fields after a form action completes (that's React's documented behaviour, not tested here), so the business probably loses everything it typed. | Save the brief first with the rules-based plan, then improve it with AI (or offer "keep the rules-based plan"). Never block saving on the AI. |
| M1 | Medium | **No global spend or quota guard.** The only limit is 30 requests/hour/user, shared by all features. A few active users can exhaust the free quota; on a paid key, cost is uncapped. | Add a daily per-user cap and a platform-wide daily budget via the `AiRequest` count, with a clear "AI is busy, use the rules-based plan" state. |
| M2 | Medium | **Client-supplied conversation and plan.** The brainstorm history (including "assistant" turns) and the provisional plan come from the browser and are sent to Gemini as assistant messages. A user can only affect their own plan, but the history isn't trustworthy evidence of what the AI said. | Persist the conversation server-side (Phase B) and send stored history, not client history. |
| M3 | Medium | **Function time budget.** Up to 3 model attempts × 18 s = 54 s inside a 60 s `maxDuration`; a slow database step on top can time out. | Cap total AI time (e.g. 40 s overall) and fall back to the rules plan. |
| L1 | Low | Scope schemas are not `.strict()`; unexpected keys are silently dropped. | Make them strict; harmless today. |
| L2 | Low | Prompt-injection defence is a single instruction line. Acceptable, because AI output is only a suggestion the business edits, and AI can't take any action. | Keep AI output advisory (already true). Wrap user content in clearly delimited data blocks when prompts are restructured. |

**Confirmed good:**
- the key is used only server-side and never sent to the browser;
- every AI action requires sign-in and checks the organisation role;
- consent is required per brief and per profile request;
- logs never contain content;
- AI cannot approve KYC/KYB, payments, refunds, agreements or publication: no code path lets it;
- no identity, bank or payment data is sent to Gemini (`briefContext` sends only brief fields).

## F. AI quality

- **Prompts:** concise and principled (no invented facts, visible assumptions, untrusted data).
  - They lack **Kintovo product context**: it's a curated execution platform with vetted Specialists and Creators, levels and fee ceilings, in Nigeria-first markets.
  - They give no guidance to **separate objective from activities**, or to keep the plan within budget and deadline.
  - The final-plan prompt asks for only 8 fields per workstream.
  - One version string covers all prompts, so they can't be versioned independently.
- **Structured output:** JSON mode plus Zod is the right approach. The missing piece is **internal consistency**: deliverables tied to roles, dependencies pointing at real workstreams, milestones referencing deliverables. The current schema has nothing to check because those links don't exist.
- **Evaluation:** none. Prompt or model changes are unmeasured today.

## G. Prioritised plan

| Priority | Change |
|---|---|
| **Critical** | H1 (paid key, or keep AI test-only) · H2 (never lose the brief) |
| **High** | `AiRequest` usage records + daily caps (M1) · total time budget (M3) · Phase B richer plan (milestones, roles, acceptance criteria, validated links) · saved scoping sessions |
| **Medium** | Server-side conversation (M2) · per-section regenerate · plan versions · configurable fallback models · strict schemas · evaluation set of 10–15 briefs |
| **Later** | Phase C talent recommendations · Phase D workspace summaries |

## H. Roadmap

**Phase A: harden what exists (about 1–2 days)**
- **Objective:** make the current features safe to open to real businesses.
- **Changes:**
  - save the brief before AI and fall back to the rules plan (H2);
  - overall AI time budget (M3);
  - `AiRequest` table and daily per-user and platform caps (M1);
  - configurable fallback models;
  - strict schemas;
  - Privacy Notice line on the AI provider's terms.
- **Files:** `scope-service.ts`, `app/workspace/actions.ts`, `rate-limit.ts`, `schema.prisma` (one additive table), Privacy page.
- **Database:** one new table (expand-only migration).
- **Tests:** a provider mock (success, malformed JSON, 429, timeout, invalid plan) and the "brief is saved when AI fails" case.
- **Done when:** no AI failure loses a brief, usage is visible to Admin, and the caps are enforced.

**Phase B: real project planning (about 1–2 weeks)**
- **Objective:** turn "workstreams" into a plan Kintovo can execute.
- **Features:**
  - a structured clarifying-questions step whose answers are stored on the brief and take precedence over old AI context;
  - the plan schema expands to overview, workstreams, roles, deliverables (with acceptance criteria and responsible role), milestones (sequence, dependencies, timeline only when grounded) and risks;
  - IDs inside the plan, with **relationship validation** (every reference must resolve);
  - saved scoping sessions (server-side conversation summary, not the full history);
  - plan versions (AI draft, edits, approved);
  - per-section regenerate;
  - the editor covers all sections;
  - an approve step that converts the plan into the project's workstreams and milestones. Nothing contractual is created.
- **Database:** `ScopingSession`, `PlanVersion` (JSON validated by Zod), plus milestone and role fields.
- **Tests:** schema and relationship validation, versioning, conversion, and an evaluation set of 10–15 briefs (the brief's list) scored against a rubric, with latency and token counts.
- **Done when:** a business goes from goal → questions → plan → edit → approve without retyping, and the evaluation set passes the rubric.

**Phase C: talent recommendations** (after B)
- The database filters candidates (category, skills, level, published, fee ceiling within budget).
- Gemini ranks only that retrieved set, with explanations citing profile fields.
- The business chooses. Nothing is automatic.

**Phase D: workspace assistance** (later)
- Summaries and progress reports built from database records only (task and milestone statuses), clearly labelled as drafts. They never change a status.

## I. Answers

1. **Keep Gemini?** Yes. The integration is sound and cheap, and the OpenAI-compatible endpoint keeps the code simple.
2. **Another provider now?** No. Nothing in the audit shows a limitation that needs one.
3. **Most important thing to improve first:** never losing a brief, and the paid key (Phase A). Then **Phase B**, the richer structured plan, which is Kintovo's core value.
4. **What works well:** consent, server-only key, JSON mode plus Zod, rules fallback, rate limiting, "never invent" profile coaching, editable plans locked after submission.
5. **Remove or simplify:** nothing needs removing. Simplify by making the fallback model list configuration rather than code.
6. **Postpone:** talent recommendations (C) and workspace assistance (D), until B is solid.
7. **What would make it valuable:** a plan the business can act on immediately. Clear deliverables with acceptance criteria and milestones that become the project's real milestones, and roles that map straight onto Kintovo's vetted Specialists within their fee ceilings. That turns "AI suggestions" into "a team I can hire today".

**Stopping here for founder review.** No implementation has started.
