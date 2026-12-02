# First production restore drill: plan and readiness report (2 December 2026)

Inspection and preparation only. **No drill was run.** No Neon branch was created or deleted. No database, Vercel or Neon setting was changed. **No restoration has passed yet.**

Facts given by the founder:
- Neon has one branch named `production`;
- the history window is 6 hours;
- `/api/health/jobs` returned `ok` for both jobs.

That last fact was confirmed independently: `GET https://kintovo.xyz/api/health/jobs` returned 200 `{"status":"ok","jobs":{"notifications":"ok","outbox":"ok"}}` at 11:28 UTC.

## 1. Where the existing restore drill lives

| File | Purpose |
|---|---|
| `.github/workflows/restore-drill.yml` | Manual workflow "Restore drill (database backup)" |
| `scripts/restore-drill.mjs` | Counts, then verifies the restored copy |
| `.github/workflows/ci.yml` ("Backup and restore rehearsal") | Same steps against CI's throwaway database on every push; passing |

## 2. How the existing workflow works

It is **not a Neon branch or point-in-time restore.** It's an **independent logical backup and restore**:
1. Reads the GitHub secret `NEON_DIRECT_URL` and rewrites a `-pooler` host to the direct host. Masked; never printed.
2. Counts rows in every `public` table of production.
3. Starts an empty Postgres container **inside the GitHub runner**, with the same major version as Neon.
4. Runs `pg_dump --schema=public` of production. This is a read: it doesn't lock or change data.
5. Counts production again.
6. Runs `pg_restore` into the container. `--clean` applies only to that container.
7. Verifies:
   - every table;
   - row counts between the before and after counts;
   - every migration applied;
   - stored-file SHA-256;
   - ledger balance;
   - `prisma migrate status`.
8. Deletes the dump and the container. Nothing is uploaded.

It uses **no Neon API, creates no Neon branch, and has no Neon API key.** Its risks:
- it reads the whole database through Neon's egress allowance (Free: 5 GB per project per month);
- production data passes through a GitHub-hosted runner (it isn't logged; the logs are public, so they show pass or fail only).

## 3. Production Neon project and branch: what can and can't be verified

| Question | Evidence available here | Status |
|---|---|---|
| Neon project and region | Database host region `aws-us-east-2`, from the migration workflow log (Stage 2) | Partly verified; project name and ID need the Neon Console |
| Is `production` the branch the live app uses? | Not visible from the repository | **Founder to verify** (step P1 below) |
| Endpoint and database used by production | Vercel `DATABASE_URL` (not readable here) | **Founder to verify** |
| Is the GitHub secret `NEON_DIRECT_URL` the same database as the live app? | Strong indirect evidence: migrations applied through that secret made the live `/api/health` report `schema: current` | Likely; confirm in P1 |
| Neon credentials for automation | No `NEON_API_KEY` or project ID anywhere in the workflows | **Not configured.** The drill below uses the Console instead. |

**P1. Founder verification (read-only, about 5 minutes)**
1. Neon Console → the project → **Branches**: note which branch is marked **Default** and whether `production` is a root branch (no parent).
2. Open `production` → **Computes**: note the endpoint ID (`ep-…`).
3. Vercel → Settings → Environment Variables → Production → `DATABASE_URL`: check that its host contains the **same** `ep-…` ID. Compare by eye; don't paste it anywhere.
4. Neon → project **Settings → Postgres**: confirm the history window shows 6 hours. Note the database size (Free allows 1 GB per project).

## 4. Recovery mechanisms

| Mechanism | What it provides now | Used by the existing workflow? |
|---|---|---|
| **Point-in-time branch** ("New branch → Past data") | A **new** branch with data as of any moment in the last 6 hours (Free: "6 hours (capped at 1 GB of history)"). Copy-on-write: Neon says branch changes don't affect the parent. | No (new: this plan) |
| **Instant restore** ("Restore" on a branch) | **Overwrites** the selected branch: "a complete overwrite of the database timeline". A backup branch `{name}_old_{timestamp}` is kept. | No. **Must not be used on `production` for a drill.** |
| **Snapshots** | Free plan: **1 manual** snapshot; no scheduled backups on Free | No |
| **Time Travel** (SQL Editor) | Read-only queries of a past moment; a temporary branch deleted 30 seconds after use | No; used in step 2 below to confirm the timestamp |
| **Independent export** (`restore-drill.yml`) | A full logical copy taken now, restored and verified off Neon; **not kept** afterwards | Yes |

Source: Neon docs (read 2 December 2026):
- [Instant restore](https://neon.com/docs/postgres/backup-restore/branch-restore)
- [Branches](https://neon.com/docs/manage/branches)
- [Plans](https://neon.com/docs/introduction/plans)
- [History window](https://neon.com/docs/postgres/backup-restore/history-window)
- [Backup & restore (snapshots)](https://neon.com/docs/guides/backup-restore)
- [Reset from parent](https://neon.com/docs/guides/reset-from-parent)
- [Create branch API](https://neon.com/docs/reference/api/branches/create-project-branch)

## 5. Is 6 hours of history enough?

**For this drill, yes.** It needs a recovery point a couple of hours old, and branch creation is near-instant.

**As a backup policy, no.**
- A problem noticed more than 6 hours later (overnight, at a weekend) can't be recovered from Neon history.
- The window shrinks if more than 1 GB of changes are written.
- There is no scheduled backup on Free.

Until that changes, the only longer-lived protection is to run the independent export **and keep** the result somewhere, which is not done today. That needs founder decisions on storage location, encryption key and cost (Stage 3 report, E). This drill proves recovery works; it doesn't extend protection.

## 6. Proposed procedure (each step needs the founder; nothing is automated)

Times are in UTC. Lagos (WAT) is UTC+1. Neon's Console may show local time, so convert carefully.

0. **P1 done.** Record the start time `S` (UTC) in `docs/restore-tests.md`.
1. **Choose the recovery point:** `T = S − 2 hours`, rounded down to the minute.
   - Example: start at 14:05 UTC (15:05 WAT) → `T = 2026-12-02T12:05:00Z`.
   - Never choose a time older than `S − 5 hours`; that keeps an hour of margin inside the 6-hour window.
2. **Confirm `T` is recoverable (read-only):**
   - Neon SQL Editor on `production` → turn on **Time Travel** and pick `T`;
   - run `SELECT max("createdAt") FROM "AuditLog";`;
   - a result at or before `T` means the point is inside the window; the picker refuses times outside it.
   - Turn Time Travel off.
3. **Create the branch** (Console):
   - **Branches → New branch**;
   - **Name:** `kintovo-restore-drill-2026-12-02`;
   - **Parent:** `production`;
   - **Data:** **Past data** at `T`.
   - "Automatically delete branch after" is checked with **1 day** by default. Keeping it is fine: the drill takes about an hour. Leaving it on counts as approving cleanup after 24 hours. If an investigation needs longer, remove or extend the expiry under the branch's settings; Neon allows this at any time, up to 30 days ahead. At expiry, Neon deletes only this branch and its compute, permanently. It can't expire `production`: Neon doesn't allow expiry on default or parent branches.
   - Create it with a compute.
   - Record the time it took. **Never press "Restore" or "Reset from parent" on `production`.**
4. **Read-only role.** Ideally done once, **at least 3 hours before step 1**, so the role already exists at `T`.

   In the Neon SQL Editor on **`production`**, as the database owner, run Neon's documented recipe, extended for sequences and future tables:
   ```sql
   CREATE ROLE drill_readonly WITH LOGIN PASSWORD '<new random password>';
   GRANT CONNECT ON DATABASE <database> TO drill_readonly;
   GRANT USAGE ON SCHEMA public TO drill_readonly;
   GRANT SELECT ON ALL TABLES IN SCHEMA public TO drill_readonly;
   GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO drill_readonly;
   ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO drill_readonly;
   ```
   - The last line covers tables created later by the role that runs it. Run it as the same owner role the migrations use.
   - This is a small production change: a new login that can only read.
   - Neon copies roles and passwords to child branches. A branch created from a time **after** the role existed has `drill_readonly` too, so one role serves both connections.
   - If you skipped the 3-hour wait, run the same SQL on the drill branch after creating it.
   - Don't use the Console **Roles** page or the API: Neon gives those roles `neon_superuser`, and the verifier refuses them.
   - The CLI alternative is `neon roles create --name drill_readonly --access read_only`.
5. **Hand the connections over securely:**
   - **one-time setup:** GitHub → Settings → **Environments** → create `restore-drill`. Set deployment branches to **main only** and required reviewers to **you**. Create it *before* the first run: a job that names a missing environment creates it with no protection.
   - Add two **environment** secrets (not repository secrets) to `restore-drill`, both **direct** connection strings for `drill_readonly`:
     - `PRODUCTION_READONLY_URL`: the `production` branch. It can stay between drills.
     - `RESTORE_DRILL_URL`: the drill branch. Delete it after the drill.
   - Don't paste either into chat, issues or files.
   - Both restore workflows now refuse any role that could write, create objects, or has superuser or `neon_superuser` rights. Neither uses `NEON_DIRECT_URL`.
6. **Verify:** GitHub → Actions → **Restore drill (Neon point-in-time branch)** → Run from `main`, with `recovery_timestamp = T`. Approve the environment prompt. It checks, read-only:
   - migrations;
   - schema, indexes and constraints against production;
   - **every foreign key for orphans**;
   - the achieved recovery point (newest change ≤ `T`, and how close);
   - file SHA-256;
   - ledger balance;
   - append-only tables not larger than production;
   - `prisma migrate status`.
7. **Smoke test** the app on the branch, in isolation (§7). Optional for the first drill; recommended.
8. **Record** in `docs/restore-tests.md`: `S`, `T`, the achieved recovery point, time to a usable branch, verification result, and who ran it.
9. **Clean up, only after founder approval:**
   - delete the environment secret `RESTORE_DRILL_URL`;
   - delete the Neon branch `kintovo-restore-drill-2026-12-02` (Branches → … → Delete), unless its 1-day expiry already removed it. Check the name carefully: never `production`. The `drill_readonly` role disappears with the branch.

**Optional second drill**, same day: run **Restore drill (database backup)** (`restore-drill.yml`). It proves an independent export works too. It reads the whole database, counting against Free egress.

## 7. Validation checks

**Database** (automated in step 6; script `scripts/restore-drill-branch.mjs`). Tested locally on 2 December 2026:
- **pass** case: 111 foreign keys, 0 orphans;
- **fail** case: a recovery point earlier than the data → refused;
- a write in its read-only session is refused (SQLSTATE 25006);
- the second guard warns when both connections show identical audit logs.

The script also reports whether each connection's role *could* write. Sessions are read-only regardless; a read-only role is the stronger guarantee. The read-only role recipe is Neon's documented one; it couldn't be tested on the local database.

**Application smoke test** (step 7): run locally against the branch, with every outside integration **switched off**:
- **Environment:**
  - only `DATABASE_URL`, `DIRECT_URL` (the branch), `AUTH_SECRET` (a new throwaway value; it signs out everyone, which is fine because only test sessions exist), and `AUTH_URL=http://localhost:3000`;
  - **unset:** `SMTP_*`, `EMAIL_FROM`, `PAGA_*`, `N8N_*`, `SENTRY_*`, `NEXT_PUBLIC_SENTRY_DSN`, `CRON_SECRET`, `JOB_SECRET`, `OBJECT_STORAGE_*`, `PRIVATE_STORAGE_DRIVER`, `GOOGLE_*`, `PAYMENT_*`, `ATTRIBUTION_*`.
  - Without them, the code refuses to email, call Paga, emit n8n events, or touch object storage.
- **Checks:**
  - `/api/health` → `schema: current`;
  - public pages render;
  - with founder approval, create a temporary test Admin **in the branch only**, sign in, and open `/workspace`, a project page and Finance operations, read-only;
  - `/api/files/<id>` for a database-stored file returns its bytes to an authorised user.
- **Never call `/api/jobs/*`** in the smoke test. The branch contains real pending notifications and queued outbox tasks from production.

## 8. File storage recovery

| Storage | Applies when | Covered by a database recovery? |
|---|---|---|
| Postgres `StoredObject` ("database" driver) | Default on Vercel when `PRIVATE_STORAGE_DRIVER` is not `s3` | **Yes:** bytes are in the database; SHA-256 is checked |
| Neon Object Storage (`s3` driver) | Only if enabled. **Production evidence (2 Dec 2026): not in use.** The live Content-Security-Policy allows only `connect-src 'self'`, so no storage origin is configured. `POST /api/uploads` returns `{"enabled":false}`. The "Copy files to object storage" workflow has never run. | Depends on the mechanism; see below |
| Local disk | Never on Vercel | n/a |

All of these live in the same storage:
- portfolio files;
- milestone submissions;
- trust evidence;
- project attachments and delivery files;
- contract or agreement attachments.

**Kintovo's actual file storage today is the Postgres `StoredObject` table** (the "database" driver, the Vercel default). So a database recovery restores the files, and the verifier checks each file's SHA-256.

**Neon Object Storage and recovery,** from Neon's docs (Buckets and Instant restore pages, updated November 2026):
- A new branch "inherits all buckets from its parent, including the objects already in them **at the moment of forking**", copy-on-write: child changes don't affect the parent.
- Instant restore "rolls back Postgres but leaves buckets and objects as they are".
- Reset from parent does reset objects.
- **Not stated:** whether a *Past data* branch gets the objects as they were at the past timestamp, or as they are when the branch is created. The wording "at the moment of forking" suggests the current state, but that's unconfirmed.
- The August 2026 changelog entry couldn't be read verbatim.

So the earlier statement "Object Storage is not covered" was **too broad**. Correction: a new branch does inherit buckets. Whether a past-data branch's objects match the restored database is **unverified**, and Neon history alone isn't an independent file backup.

This doesn't affect today's drill, because no files are in object storage. Before switching object storage on, verify this behaviour with a test bucket and a past-data branch, and decide on an independent file backup.

## 9. Safety assessment

| Check | Assessment |
|---|---|
| Production branch not overwritten | Safe **if** the branch is created with "New branch → Past data". **Danger:** "Restore" or Instant restore on `production` overwrites it. "Reset from parent" doesn't apply to a root branch (Neon refuses it), but **check that `production` is a root branch** in P1. |
| Production connection strings unchanged | Creating a branch doesn't change the parent's connection details. No Vercel variable is touched in this plan. |
| Live app not redirected | Only the GitHub environment secret `RESTORE_DRILL_URL` and, for the smoke test, a git-ignored local `.env.*` get the branch URL. The workflow has no Vercel token and changes no deployment. It refuses a branch URL equal to the production endpoint, and the script warns if both databases look identical. |
| No payments or payouts | Paga is Sandbox-only and Live is refused in code. The smoke test runs without any `PAGA_*` keys; the verifier only reads. |
| No notifications or emails | Verifier: read-only. Smoke test: no SMTP, no n8n, no job endpoints. **Risk to avoid:** pointing a deployment that *has* SMTP or Paga keys at the branch would email real users and re-run queued tasks. Never use a Vercel preview with production keys for this. |
| Secret exposure | `RESTORE_DRILL_URL` is an **environment** secret, released only to runs from `main` after your approval. Pull-request workflows, other branches and forks can't read it. It's passed only to the three steps that need it, not while dependencies install. GitHub masks it in logs; the script prints no values. Delete it after the drill. **Existing gap (not new):** `NEON_DIRECT_URL` is a repository secret with owner rights. Any workflow run from a branch in this repository could read it if the workflow were edited to do so. Moving it to a protected environment is recommended separately. |
| Branch not publicly exposed | Neon endpoints need the password, and the drill role can only read. |
| Test data handled securely | The branch is a full copy of real personal data (accounts, bcrypt hashes, encrypted bank data, files). Access: founder and the operator running the check only. Delete promptly after approval. |
| Cleanup only after approval | Keeping the default 1-day expiry is an approved, automatic cleanup that deletes only the drill branch. Otherwise remove it and delete manually. |

## 10. Estimated cost

On the Neon **Free** plan, with figures from Neon's plans page:
- **$0 charged.**
- The branch counts toward the 10 branches per project, and Time Travel uses a temporary one.
- The compute uses part of the 100 CU-hours a month: about 0.25–1 CU-hour for an hour-long drill (estimate).
- Storage is copy-on-write, within the 1 GB per project.
- The verifier computes hashes inside Postgres, so egress is small.
- The optional export drill transfers the whole database out (Free egress 5 GB per month).
- GitHub Actions minutes are free for public repositories.

## 11. Missing implementation or configuration

1. **Prepared on branch `restore-drill-prep-2026-12-02`; needs your approval to merge** (not on `main`). Also, a one-time GitHub environment `restore-drill` (main only, you as reviewer):
   - `scripts/restore-drill-branch.mjs`;
   - `.github/workflows/restore-drill-branch.yml`;
   - this document.
2. **No Neon API key or project ID** exists for automation. This plan uses the Console on purpose. Automating branch creation would add a secret with power to delete branches, which isn't worth it for a manual drill.
3. **P1 verification** of the production branch and endpoint.
4. **Long-term backup gap:** a 6-hour window, 1 manual snapshot, no kept off-Neon copy (§5). Decision needed.
5. **Object storage:** not used today. Before enabling it, test past-data branch behaviour and decide on an independent backup (§8).
6. **Recommended separately:** move `NEON_DIRECT_URL` into a protected environment, and use a read-only production role for comparisons (§9).

## 12. Recommendation

**GO, with conditions.** Execute once:
- (a) P1 confirms `production` is the live database, and is a root branch;
- (b) the prepared files are merged;
- (c) the `restore-drill` environment exists with its protections;
- (d) the founder runs steps 0–6 personally, or authorises them.

**NO-GO** for any approach that uses "Restore" or Instant restore on `production`, or that points a deployment with production integrations at the branch.

Until steps 3–8 are completed and recorded, **the restore drill has not passed.**

## 13. Production credential audit (`NEON_DIRECT_URL`)

| Workflow | Trigger | Database work | Privilege needed | Uses after this change |
|---|---|---|---|---|
| `migrate-neon.yml` | push to `main` (migration files) and manual | `prisma migrate deploy` (schema changes) | Owner | `NEON_DIRECT_URL` (unchanged) |
| `initialize-neon.yml` | manual | `prisma migrate deploy` | Owner | `NEON_DIRECT_URL` (unchanged) |
| `copy-files-to-object-storage.yml` | manual (never run) | Reads files and updates `FileAsset` rows | Read and write data, no schema changes | `NEON_DIRECT_URL` (unchanged) |
| `restore-drill.yml` | manual | `pg_dump`, counts | **Read-only** | `PRODUCTION_READONLY_URL` (environment `restore-drill`) |
| `restore-drill-branch.yml` | manual | Read-only comparison | **Read-only** | `PRODUCTION_READONLY_URL` + `RESTORE_DRILL_URL` (environment `restore-drill`) |

`NEON_DIRECT_URL` is **not** moved, renamed or deleted. Its three remaining consumers need it.

**Pre-existing weaknesses** (separate decision):
- It is a repository secret, so a workflow edited on any branch in this repository could read it.
- In `migrate-neon.yml` and `copy-files-to-object-storage.yml` it is set at job level, so it is present while `npm ci` runs package install scripts.

**Recommended later:**
- move it to a protected `production-migrations` environment, deployable from `main` only. Note that `migrate-neon.yml` runs automatically on push, so a required reviewer there would pause every migration until approved;
- scope it to the steps that need it;
- give `copy-files-to-object-storage.yml` a data-only (non-owner) role.
