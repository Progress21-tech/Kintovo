# A. Stage 3 verification report

Checked independently on 2 December 2026 at 02:48 UTC, against the Stage 3 brief and `docs/stage3-infrastructure-report-2026-12-02.md`.

**Verdict: Stage 3 is not yet genuinely complete.** Its code and tests are in place and verified. Two critical items have not been proven in production. Neither blocks Stage 4, which is design and approval work. **Both block Stage 5**, because live money must not move until backups and the scheduled jobs that retry and reconcile payments are proven.

## Requirement classification

| Requirement | Classification | Evidence |
|---|---|---|
| Migration safety (gate on destructive and edited migrations) | Complete and verified | CI run 46796986959 "Migration safety check: success"; runs again before production migrations (`migrate-neon.yml`); 8 unit cases |
| Production schema current | Complete and verified | `GET /api/health` → `{"status":"ok","database":"ok","schema":"current"}` (02:48 UTC) |
| Transaction handling and idempotency on money paths | Complete and verified | Outbox, Paga and ledger tests: 93 of 93 pass; CI green |
| File storage security (validation, authorisation, signed URLs) | Complete and verified (code); object storage itself off | `/api/files/<id>` without sign-in → 401 (live); upload tests |
| Server Action authorisation | Complete and verified | `server-action-guards.test.ts`, including a negative test that failed as intended |
| Webhook security | Complete and verified | Live unsigned POSTs: Paga accounts and payouts 401, USD 400, attribution 401; generic payment webhook disabled (503) |
| Security headers | Complete and verified | Live: CSP, HSTS, `nosniff`, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy |
| Dependency vulnerabilities | Complete and verified | `npm audit`: 0; CI gate "Dependency audit: success" |
| Secrets not in source or browser | Complete and verified | Tracked-file scan clean; only 4 non-secret `NEXT_PUBLIC_*` values |
| CI/CD (type check, lint, tests, restore rehearsal) | Complete and verified | CI run 46796986959: every step succeeded |
| Background processing (outbox, retries, `DEAD` handling) | Complete and verified (code) | Tests; System health check |
| **Scheduled jobs actually running in production** | **Implemented but not verified** | `GET /api/health/jobs` → 503 `{"notifications":"never","outbox":"never"}`. Expected before the first runs at 07:00 and 07:30 UTC, but this is also the only evidence that `CRON_SECRET` is set. |
| **Backup recovery** | **Implemented but not verified** | The restore drill workflow exists and its CI rehearsal passed, but it has **never run against production** (no "Restore drill" run in the Actions history). `docs/restore-tests.md` has no entries. |
| Sentry configuration | Implemented but not fully verified | Code and owner confirmation. Alert rules can't be seen without Sentry access |
| UptimeRobot | Implemented but not fully verified | Owner confirmation for `/api/health`. The jobs monitor isn't added yet (it needs the jobs to run first) |
| Environment separation (Preview vs Production) | Partially complete | Preview branching built and off; Vercel values need console access |
| Connection pooling in production | Implemented but not verified | Needs the Vercel `DATABASE_URL` host and `DATABASE_POOL_MAX` |
| Separate database roles | Incomplete (founder decision) | Designed only |
| Off-provider backup copy | Incomplete (founder decision) | Not set up |
| Upload malware scanning | Incomplete (spend decision) | Not set up |

## Re-check, 2 December 2026 at 03:58 UTC

- **Scheduled jobs:** `GET https://kintovo.vercel.app/api/health/jobs` → 503 `{"notifications":"never","outbox":"never"}`. Still before the first scheduled runs (07:00 and 07:30 UTC), so **still not verified**.
- **Restore drill:** no "Restore drill" run in the GitHub Actions history. **Not done.**
- **Custom domain (new):** DNS now points only to Vercel, and Auth.js on `kintovo.xyz` reports `https://kintovo.xyz/api/auth/callback/google`. But every page on `kintovo.xyz` was in a **redirect loop**: Vercel Domains sent `kintovo.xyz` → `www`, and the app's canonical redirect sent `www` → `kintovo.xyz`. API routes were unaffected. The founder is correcting the Vercel Domains setting.

## Update, 3 December 2026

- **Backup recovery: verified.** Two restore drills passed against production on 2 December 2026 with the read-only role `drill_readonly`: the Neon branch drill (run 46983762451) and the backup drill (run 46985887161, a full `pg_dump` restored outside Neon). Both are recorded in `docs/restore-tests.md`. Recovery to an earlier moment (a past-data branch) is not yet proven.
- **Scheduled jobs: verified.** `GET https://kintovo.xyz/api/health/jobs` → 200 `{"status":"ok","jobs":{"notifications":"ok","outbox":"ok"}}` (checked 3 December 2026). Whether UptimeRobot monitors this URL is still for the founder to confirm.
- Blockers 1 and 2 below are therefore closed, except the UptimeRobot monitor in item 2. Blocker 3 (job frequency) is still open.

## Blockers before Stage 5 (live payments)

1. **Run the restore drill against production** and record a pass in `docs/restore-tests.md`. Payment records must be recoverable before they exist.
2. **`/api/health/jobs` returns 200** after a daily cycle, and is monitored by UptimeRobot. Payment retries and reconciliation run on these jobs.
3. **Decide on the jobs schedule.** Once a day (Vercel Hobby) is too slow for live payment retries and reconciliation alerts. Vercel Pro (`*/5`) or an external scheduler using `JOB_SECRET` is needed before live collections.
4. **Confirm connection pooling** (the `-pooler` host and `DATABASE_POOL_MAX`) and that Preview and Production use separate Paga keys.

Re-check items 1 and 2 with `GET /api/health/jobs` and the Actions history. Nothing else in Stage 3 needs to be redone.
