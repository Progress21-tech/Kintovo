# Monitoring setup

Kintovo now has three layers of monitoring. The code is in place. Two layers need an account and a few settings from you before they do anything.

| Layer | What it catches | Status |
|---|---|---|
| **System health** (`/workspace/admin/health`) | Stuck Paga transfers and payouts, unreimbursed reversals, failed Paga account setup, unprocessed webhooks, failed payment obligations, email backlog, database out of date, missing settings | Works now. Admins are emailed when something changes. |
| **Error monitoring** (Sentry) | Any crash or error page, on the server or in the browser, with the page and the reference number users see | Off until you add the DSN (step 1) |
| **Uptime monitor** | The site or database going down, or the database falling behind its updates | Needs an external account (step 2) |

## Step 1: Sentry (about 10 minutes)

1. Create a free account at sentry.io. Then create a project and choose **Next.js** as the platform.
2. Copy the project's **DSN**. It looks like `https://abc123@o123.ingest.sentry.io/456`.
3. In Vercel, open Project → Settings → Environment Variables. Add the following for **Production**. Add them to Preview too if you want errors from preview deployments.
   - `SENTRY_DSN` = the DSN
   - `NEXT_PUBLIC_SENTRY_DSN` = the same DSN
4. Optional, for readable stack traces: create an auth token in Sentry (Settings → Auth Tokens, with the `project:releases` scope). Then add `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` (your organisation slug) and `SENTRY_PROJECT` (the project slug).
5. Redeploy: Vercel → Deployments → the latest → Redeploy.
6. In Sentry, go to Alerts → Create alert → "Issues". Choose **a new issue is created**, and send it to your email. Sentry's default "alert on new issues" rule usually covers this already.
7. Check it: `/workspace/admin/health` should show **Error monitoring: OK**.

Privacy: Kintovo sends no cookies, headers, form contents or link parameters to Sentry. Browser reports go through `/monitoring` on your own domain.

## Step 2: Uptime monitor (about 5 minutes)

Use any external uptime service, such as Better Stack, UptimeRobot or Checkly. Most have a free plan.

1. Create an HTTP monitor:
   - **URL:** `https://kintovo.xyz/api/health` once the custom domain is live (docs/custom-domain-setup.md); until then `https://kintovo.vercel.app/api/health`
   - **Interval:** 1–3 minutes
   - **Expect:** status `200`, and optionally a body containing `"status":"ok"`
2. Send alerts to your email and phone. Alert after 2 failed checks in a row, to ignore brief blips.

This endpoint returns `503` if the database is unreachable, or if a deploy needs database updates that haven't been applied yet. The second case is what happened on 1 December 2026.

3. **Add a second monitor for the scheduled jobs** (Stage 3). The health alerts below are sent *by* a scheduled job, so if the jobs stop, nothing would tell you. This monitor still works when they stop:
   - **URL:** `https://kintovo.vercel.app/api/health/jobs`
   - **Interval:** 60 minutes (the jobs run daily, so checking more often adds nothing)
   - **Expect:** status `200`
   - Add it **after both jobs have run once** following the deploy (after 07:30 UTC). Until then it returns `503` with `"never"`.

   It returns `503` when a job has not completed a run for more than 26 hours, or its last run failed. The body names the job and its state (`ok`, `late`, `failed` or `never`), and nothing else. System health → **Scheduled jobs** shows when each job last ran.

## Step 3: Make sure the health alerts can reach you

The health alerts are sent by the scheduled job that runs daily at 07:00 UTC. They need:

- `CRON_SECRET` set in Vercel. Without it, Vercel's scheduled call is rejected.
- Email settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM`). Without them, alerts appear only as in-app notifications.
- At least one account with the **Admin** platform role and a real email address.

The System health page shows a warning if `CRON_SECRET` or email is missing, or if a job is late or failed.

On Vercel Hobby the job runs once a day. On Pro, change the schedule in `vercel.json` to every 15 minutes (`*/15 * * * *`) so alerts arrive within minutes.

## What each status means

- **OK:** nothing to do.
- **Check:** something may need attention soon, for example a webhook unprocessed for 15 minutes.
- **Action needed:** money or data is affected, for example a reversed payout that hasn't been reimbursed, or the database is behind its updates.

Each problem row links to the page where it is resolved (usually Finance operations). An unchanged problem is emailed at most once every 20 hours. A new or worse problem is emailed on the next run.

## Step 4: Automatic fix proposals (optional)

When Sentry finds a new error, Claude Code investigates and, if the cause is in Kintovo's code, opens a **draft pull request** with a fix and a test. Nothing goes live until you review and merge it. The workflow is `.github/workflows/sentry-autofix.yml`.

**One-time setup:**
1. **Anthropic API key.** Create one in the Anthropic Console. In GitHub, go to the repository → Settings → Secrets and variables → Actions → New repository secret, and add it as `ANTHROPIC_API_KEY`. Each attempt costs API usage, typically a few cents to a couple of dollars.
2. **Labels.** In GitHub → Issues → Labels, create `autofix` and `needs-careful-review`.
3. **Connect Sentry to GitHub.** In Sentry, go to Settings → Integrations → GitHub → Install, and allow access to the Kintovo repository.
4. **Make Sentry open issues.** In Sentry, go to Alerts → your "new issue" rule → add the action **Create a GitHub issue** in this repository.
5. **Optional: protect `main`.** In GitHub → Settings → Branches → Add rule for `main`, tick **Require a pull request before merging** and **Require status checks to pass** (choose the **CI** check). This stops any change reaching `main` without review. The trade-off: direct pushes to `main` (including Claude Code sessions asked to "push to main") are then refused and must go through a pull request instead. Draft pull requests from the auto-fix workflow can never be merged without a person either way.

**How it behaves:**
- It runs once per error issue. To ask for a fix on any other issue, add the `autofix` label to it.
- Claude can only read and edit files and run the checks. Creating the branch, the pull request and the issue comments are done by the workflow, not by Claude. No production secret is available to it.
- If the cause isn't in the code (a setting, an expired password, a provider outage), Claude makes no change and explains the cause in a comment on the issue.
- Changes touching payments, sign-in, permissions, the database schema or workflows get the `needs-careful-review` label.
- **Always check the Vercel preview link** on the pull request before merging.

GitHub does not start other workflows from pull requests opened by a workflow, so the **CI** check will not run on these drafts by itself. The auto-fix workflow runs the same type check, lint and tests before it opens the pull request. To run CI as well, close and reopen the draft, or push a commit to it.
