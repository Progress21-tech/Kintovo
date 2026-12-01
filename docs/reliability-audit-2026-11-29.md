# Production reliability audit — 29–30 November 2026

Branch: `reliability-audit-2026-11-29`. Scope: find and repair the causes of the generic "Something went wrong" page, verify the core journeys in a real browser, and record what remains. No features were redesigned or removed; no security checks were relaxed.

## How it was tested

- **Environment:** production build (`next build` + `next start`, Next.js 16.4.6) against a local PostgreSQL (`prisma dev`) with every migration applied and the fictional demo seed loaded. Browser: Google Chrome driven by `playwright-core`.
- **Route crawl** (`scripts/e2e-browser-crawl.mjs`): signs in through the real sign-in form as each of the 9 seeded roles, opens every workspace route (including routes outside the role's navigation, to check refusals are clean) and follows links found on pages. Records error boundaries, HTTP 5xx, page errors, console errors and failed requests.
- **Journey** (`scripts/e2e-browser-journey.mjs`): one end-to-end run across five accounts, using the UI forms, from a new business sign-up to a completed, rated project, plus the creator campaign cycle and admin checks.
- **Server logs** were read after every run. Outcomes the UI could not confirm were checked in the database.
- **Production** (`kintovo.vercel.app`) was probed only with anonymous read-only requests: `/`, `/sign-in`, `/register`, `/api/health` and `/api/auth/session` respond, and `/workspace` redirects to sign-in. Authenticated production pages, Vercel logs and the Neon database were not accessible, so production-only causes are covered by detection (below), not by reproduction.

## Route inventory

| Area | Routes | Who can use them |
|---|---|---|
| Marketing (public) | `/`, `/about`, `/contact`, `/privacy`, `/terms`, `/design-system`; `/how-it-works`, `/for-businesses`, `/for-professionals`, `/for-creators` redirect to home-page sections | Everyone |
| Account | `/sign-in`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`, `/consent`, `/google-onboarding`, `/invitations/accept`, `/r/[referralCode]` | Everyone / signed-in for consent and onboarding |
| Workspace (all) | `/workspace`, `/workspace/notifications`, `/workspace/settings` | Any signed-in account |
| Business | `/workspace/projects`, `/workspace/projects/new`, `/workspace/projects/[projectId]`, `/workspace/talent`, `/workspace/campaigns`, `/workspace/campaigns/[campaignId]/report`, `/workspace/agreements`, `/workspace/payments`, `/workspace/funding`, `/workspace/reports`, `/workspace/organisations` | Organisation members (funding: owners/admins) |
| Specialist | `/workspace/professional`, `/workspace/opportunities`, `/workspace/profile`, `/workspace/profile/trust`, `/workspace/profile/assessments`, `/workspace/earnings` | Specialist profile holders |
| Creator | `/workspace/campaigns`, `/workspace/profile`, `/workspace/earnings` | Creator profile holders |
| Operations | `/workspace/operations`, `…/briefs`, `…/trust`, `…/assessments`, `…/disputes`, `…/complaints`, `…/campaigns`, `…/settings` | ADMIN, OPERATIONS |
| Finance | `/workspace/operations/finance`, `/workspace/admin/webhooks` | ADMIN, FINANCE |
| Admin | `/workspace/admin`, `/workspace/admin/users`, `/workspace/admin/audit` | ADMIN |
| API | `/api/health`, `/api/auth/[...nextauth]`, `/api/files/[fileId]`, `/api/jobs/notifications` (cron), `/api/webhooks/payments`, `/api/webhooks/attribution`, `/api/webhooks/paga/{accounts,usd,payouts}` | Public / session / signed webhooks |

## Reliability issue register

| # | Severity | Page / action | Role | What the user saw | Root cause | Repair | Status | Evidence |
|---|---|---|---|---|---|---|---|---|
| R1 | **Critical** | Talent → Shortlist (`shortlistTalent`) | Business owner / admin / PM | "Choose a project to save this candidate." on every attempt | The form has no `note` field. `FormData.get("note")` returns `null`, and Zod's `.optional()` accepts `undefined` but rejects `null`, so validation always failed. Shortlisting is the only way to invite a specialist, so the whole hire journey (invite → proposal → agreement → delivery) was blocked for real users. | Map the missing field to `undefined` (`app/workspace/talent/actions.ts`). | Fixed | Journey run 1: shortlist failed and every later step was blocked. After fix: shortlist, invite, proposal, counteroffer, agreement and delivery all pass. Regression test in `src/server/reliability-audit.test.ts`. |
| R2 | **High** | Agreement acceptance (and any multi-step action) | Business, specialist | Generic error page (HTTP 500) — intermittently; the same step passed in an earlier run | Prisma's default interactive-transaction timeout is 5 s. `acceptAgreement` runs ~10 sequential queries in one transaction; it took 9.2 s and Prisma aborted it with `P2028`, which surfaced as the generic error. On Vercel → Neon every query is a network round trip and a suspended Neon compute takes seconds to wake, so production is exposed to the same failure. Other long transactions: milestone review/approval, change requests, payouts, campaign actions. | Client-wide transaction defaults of 10 s wait / 20 s total, overridable by `DATABASE_TRANSACTION_MAX_WAIT_MS` / `DATABASE_TRANSACTION_TIMEOUT_MS` (`src/server/db.ts`). Transactions remain atomic. | Fixed | Server log captured `P2028 … timeout 5000 ms, 9234 ms passed` with digest `2261584761`. Final run: agreement acceptance passes; zero server errors in the log. |
| R3 | **High** | Every error page ("Try again" button) | All | Clicking "Try again" did nothing (client exception) | `app/error.tsx` and `app/global-error.tsx` called `unstable_retry`, a prop that existed only in Next.js 16.2. `package.json` allows `next@^16`, the lockfile has 16.4.6, which passes `retry` and `reset` instead, so the handler was `undefined`. The type error was not caught because the props were typed by hand. | Shared `ErrorFallback` (`src/components/ErrorFallback.tsx`) uses `retry`, then `unstable_retry`, then `reset`, then a page reload, so a framework upgrade cannot break it again. | Fixed | Confirmed in `node_modules/next/dist/client/components/error-boundary.js` (passes `reset`, `retry`) and Next's own docs ("v16.3.0: `retry` prop became stable"). Unit test covers the fallback order. |
| R4 | Medium | Any failing workspace page | All | Whole screen replaced by the error card, losing the sidebar | Only a root-level error boundary existed. | `app/workspace/error.tsx` keeps the top bar and sidebar so the user can retry or move elsewhere. | Fixed | Build passes; final crawl clean. |
| R5 | Medium (detection) | Whole site after a deploy with new migrations | All | Generic error on pages that read new tables/columns | Migrations reach Neon only through the manually-run "Apply database migrations to Neon" workflow; the Vercel build does not run them. `/api/health` only ran `SELECT 1`, so a database behind the code looked healthy. | `/api/health` now also reports `schema: current / behind / failed_migration / unknown` and returns 503 when behind (`src/server/schema-status.ts`). Migration names are not exposed. A test fails if a migration is added without updating the expected name. | Fixed (detection) | Local: `{"status":"ok","database":"ok","schema":"current"}`. Production state unverified — see "Actions for you". |
| R6 | Medium (diagnosis) | All server errors | — | "Reference: <digest>" with no way to find the cause | Unhandled server errors were only in Next's default log output, without the request id or route type. | `instrumentation.ts` `onRequestError` writes one JSON line per failure: digest (matches the reference users see), Vercel request id, method, path without query string (tokens are never logged), route, route type (render/action/route), error name, Prisma code and message. | Fixed | Captured R2 above as `{"event":"request_failed","digest":"2261584761",…,"errorCode":"P2028",…}`. |
| R7 | Low | Build | — | Build failed once | `next/font` downloads Google Fonts at build time; a network hiccup on the build machine failed the build. Not a code defect; Vercel's network is normally reliable. | None (noted). Self-hosting the font files would remove the dependency. | Open (low) | Build log: "Failed to fetch Onest from Google Fonts"; retry succeeded. |

### Checked and found sound

- 374 page loads (every route × 10 sessions including anonymous) before the fixes and again after: no error boundaries, no 5xx, no page errors. Out-of-role routes redirect or 404 cleanly rather than crash.
- Server actions' signatures match how their forms call them. `redirect()` is never swallowed by a `try/catch`.
- Other optional fields read with `FormData.get()` are present in their forms (R1 was the only instance).
- Duplicate-rating handling: under Prisma 7.10 with the pg adapter, a unique violation is `P2002` with "Unique constraint failed…", so the existing text check works.
- `agreement.terms!` non-null assertions are safe: agreements are always created with terms in the same transaction.
- Paga compensation after milestone approval records provider failures instead of throwing, so approval is not undone or shown as an error.
- Locally, migrations and `schema.prisma` have no drift (`prisma migrate diff` is empty).

## Journeys tested (final run, production build)

All outcomes were verified; 39 steps by the UI and the 4 marked † by reading the database (the UI check in the script was too strict, e.g. the status pill is uppercased by CSS).

| Journey | Steps | Result |
|---|---|---|
| Business onboarding | Register business account with organisation; sign in | Pass |
| Goal discovery / project creation | Create brief (rules-based plan), submit for human review | Pass |
| Operations review | Move brief to matching | Pass |
| Talent discovery | Talent search for the project; shortlist; invite | Pass (failed before R1 fix) |
| Proposal and negotiation | Specialist proposal ₦300,000 → business counteroffer ₦250,000 → specialist accepts | Pass |
| Agreement acceptance | Specialist accepts; business accepts → project ACTIVE, milestone created | Pass (intermittent 500 before R2 fix) |
| Project workspace / tasks | Create task; post project message | Pass |
| Milestone submission, revision, approval | Start; submit; request revision† ; resubmit; approve → obligation ₦250,000 `EARNED_ON_APPROVAL` in the ledger | Pass |
| Completion and ratings | Mark project complete† ; both parties rate† † ; rating form no longer offered | Pass |
| Financial records | Business payments page; specialist earnings page | Pass (pages load; amounts checked in database) |
| Creator campaign | Create campaign and invite creator; creator accepts terms; submits content; business approves; creator records publication | Pass |
| Notifications | List; mark all read | Pass |
| Administration | User search; audit log with invalid filters; audit log shows the journey's events | Pass |

Not exercised in the browser: password reset and email verification (need SMTP), Google sign-in (needs OAuth credentials), AI planning (needs a live provider key), file uploads, Paga funding and payouts (Sandbox disabled), dispute resolution by operations, verification (trust review) decisions, withdrawals. The existing automated tests cover parts of these at the server level.

## Tests executed

| Check | Result |
|---|---|
| `next build` (includes TypeScript) | Pass |
| `eslint .` | 0 errors (warnings unchanged: unused variables) |
| `npm test` (9 files, serial, local PostgreSQL) | 46 tests, 46 pass, 0 fail |
| Browser route crawl, before fixes | 374 page loads, 0 problems |
| Browser route crawl, final build | 383 page loads, 0 problems |
| Server log during final journey and crawl | 0 `request_failed` entries |
| Browser journey, final build | 43/43 outcomes verified (39 UI, 4 database) |

## Files changed

- `app/workspace/talent/actions.ts` — R1.
- `src/server/db.ts`, `.env.example` — R2.
- `src/components/ErrorFallback.tsx` (new), `app/error.tsx`, `app/global-error.tsx`, `app/workspace/error.tsx` (new) — R3, R4.
- `src/server/schema-status.ts` (new), `app/api/health/route.ts` — R5.
- `instrumentation.ts` (new) — R6.
- `src/server/reliability-audit.test.ts` (new), `package.json` (test list) — regression tests.
- `scripts/e2e-browser-crawl.mjs`, `scripts/e2e-browser-journey.mjs` (new) — repeatable browser tests.

**Database changes:** none. No migrations were added.

## Actions for you (production)

1. **Check the schema after deploying:** open `https://<your-domain>/api/health`. If it shows `"schema":"behind"` (HTTP 503), run the *Apply database migrations to Neon* workflow. The 20 November audit also required this, and if it was never run, file uploads and pages using the newest tables fail with the generic error.
2. **Look up past errors:** in Vercel → Logs, search for `request_failed` (new) and the digest a user reports. Error code `P2021`/`P2022` = missing migration; `P2028` = transaction timeout; `P1001` = database unreachable.
3. **Enable Vercel Skew Protection** (Project → Settings → Advanced). Without it, a user who has a page open during a deploy gets the generic error on their next form submission, because Server Action ids change between builds.
4. Confirm `CRON_SECRET` is set (from the 20 November audit).

## Remaining issues and technical debt

| Severity | Item |
|---|---|
| Fixed 1 Dec 2026 | **Silent failures.** 131 bare `return;` guards in plain-form actions now call `actionError()` (`src/server/action-feedback.ts`), which returns the user to the same page with a message shown by `ActionNotice` in the workspace layout. The 11 remaining `return;` lines are optimistic-concurrency guards inside transactions (another user changed the record first; the refreshed page shows the current state). `src/server/action-feedback.test.ts` fails if a new bare `return;` is added. Browser-verified: message shown, page kept, dismiss, repeat failure shown again. |
| Fixed 1 Dec 2026 | Raw Zod messages. A global Zod error map produces plain wording, and `issueMessage()` prefixes the field name ("Password must be at least 12 characters."). Schema-defined messages are kept as written; hidden-ID failures show the action's own message. |
| Medium | Project detail page loads the whole project graph in one query, with no limits on task comments, milestone events or dispute notes. Fine now; will slow down as projects age. |
| Low | Duplicate-detection by error-message text in the two rating actions; prefer `error.code === "P2002"`. |
| Low | `next/font` fetches Google Fonts at build time (R7). |
| Low | ESLint warnings for unused variables (16). |

## Notes for the next architecture phase (not implemented)

- **Horizontal scale:** the app is stateless on Vercel; rate limits and sessions live in Postgres/JWT, so instances scale out. Database connections are the limit — keep `DATABASE_URL` on Neon's pooled endpoint and size `DATABASE_POOL_MAX` per instance.
- **Database growth:** audit log, notifications, ledger and `StoredObject` (uploaded file bytes are stored in Postgres on Vercel) grow without retention or archiving. Files should move to object storage (the S3 adapter is still outstanding from the 18 November audit).
- **Background jobs and queues:** there is no queue. Work runs inline or in `after()` (emails, Paga provisioning), plus one daily Vercel Cron. A failed `after()` task is only logged, not retried. Payouts, reconciliation, attribution and notifications need a durable job table or queue with idempotency keys and retries.
- **Payment providers:** Paga-specific tables (`PagaAccount`, `PagaPayout`, `PagaUsdCollection`, …) sit beside the internal `CompensationObligation` / `LedgerEntry`. The internal ledger should stay provider-neutral, with provider transactions linked to ledger entries through a separate provider-transaction table.
- **Multi-currency and stablecoins:** amounts are whole units (`Int`) in NGN/USD/GBP/EUR and the ledger has no exchange-rate or asset fields. Stablecoins such as USDT need minor-unit or decimal amounts with per-asset precision, an explicit asset/network field, FX rate and source captured at transaction time, and provider-specific records kept outside the internal ledger. No custody, transfers or collection should be built until that design is approved.
- **n8n automation:** there is no outbound event stream. Emitting signed domain events (e.g. milestone approved, agreement active) from the existing audit-log writes would let n8n subscribe without database access.
- **AI provider abstraction:** AI calls go through one OpenAI-compatible endpoint configured by `AI_*` variables, with per-account rate limiting and rules-based fallback. Adding providers means adding adapters behind `scope-service.ts`.
- **Monitoring and recovery:** this audit added structured error logs and a schema-aware health check. There is still no alerting, error-tracking service or uptime monitor; point one at `/api/health` and alert on `request_failed` log lines.

## Production readiness

The defects found are fixed and the core hire-to-completion and creator-campaign journeys now work end to end in a browser on a production build. Kintovo is **not yet production-ready**: the production database state was not verified (action 1), payments run only as obligations and simulated records (Paga Sandbox disabled), email-dependent flows, uploads, disputes, verification and withdrawals were not browser-tested, and silent form failures remain. Recommended order: deploy this branch → check `/api/health` → enable Skew Protection → fix silent failures → browser-test the untested flows on a staging deployment.
