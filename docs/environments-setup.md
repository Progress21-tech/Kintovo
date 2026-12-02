# Development, preview and production environments

Goal: previews and testing never touch production data, files, payments or email (security-and-access-control.md §5).

| | Development (your machine) | Preview (each pull request or branch on Vercel) | Production |
|---|---|---|---|
| Database | Local `prisma dev` | **Its own Neon branch**, created automatically for each preview | Neon `main` branch |
| Database updates | `prisma migrate deploy` | Applied during the preview build (`scripts/preview-migrate.mjs`) | GitHub workflow, automatically on push to `main` |
| Files | `local` driver | The preview branch's own copy of the bucket (Neon files branch with the database) | Production bucket |
| Paga | Sandbox | Sandbox keys | Sandbox until Live is approved |
| Email | None, or a test inbox | A test inbox (Mailtrap or similar) | Production SMTP |
| Sentry | Off | On, tagged `preview` | On, tagged `production` |
| Who can open it | You | Your team only (Vercel Deployment Protection) | Everyone |

## One-time setup

### 1. Give every preview its own database branch
1. In **Vercel → your project → Storage** (or Integrations), open the **Neon** connection. Turn on **Create a branch for each preview deployment**. Production keeps using `main`.
2. Check **Vercel → Settings → Environment Variables → Preview**. `DATABASE_URL` and `DATABASE_URL_UNPOOLED` should now be managed by the Neon integration, and must **not** be copies of the production values.
3. Add `MIGRATE_ON_PREVIEW_BUILD` = `true`, for **Preview only**. Never add it to Production.

From then on, a preview build applies any new database updates to its own branch before it starts. Production is never touched by a preview. The script refuses to run on production builds, and does nothing unless that setting is present.

**Data in previews:** Neon creates each preview branch as a copy of `main`, so previews contain real accounts and, once object storage is enabled, real files. That's acceptable only while previews are restricted to your team (step 3). Before inviting outside testers, use a staging branch with test data instead. I can build an anonymising script for that when it's needed.

### 2. Separate the other settings
In **Vercel → Settings → Environment Variables**, make sure the **Preview** values differ from **Production** for:
- `PAGA_*`: Sandbox keys only.
- `SMTP_*` and `EMAIL_FROM`: a test inbox, so previews can't email real users.
- `AUTH_SECRET`: a different random value, so sessions don't carry over between environments.
- `AUTH_URL`: leave it unset for Preview. Next-auth then uses the preview's own address.
- `CRON_SECRET`: Vercel runs scheduled jobs only on Production, so it isn't needed for Preview.

Object storage works on its own: the credential belongs to `main` and every branch created from it, and each preview branch sees its own copy of the files.

### 3. Restrict who can see previews
In **Vercel → Settings → Deployment Protection**, set **Vercel Authentication** to cover at least *Preview deployments*.

## Checking it
Open a pull request, or push to any branch other than `main`. In the preview's build log you should see:
- `[preview-migrate] applying migrations to the preview branch database at ep-…` with a different host from production;
- `No pending migrations` or the list of updates it applied.

Production build logs show `[preview-migrate] skipped (VERCEL_ENV=production…)`.
