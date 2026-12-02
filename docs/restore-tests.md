# Restore test log

Record every database restore test here: Neon branch restores (docs/operations-runbook.md §1) and restore drills from a full backup (§1b). Also note the CI rehearsal results that prove the drill itself works.

| Date | Restore point | Time to usable | Checks | Result | By |
|---|---|---|---|---|---|
| 2026-12-02 | Neon branch `kintovo-restore-drill-2026-12-02`, copied from `production` at about 18:50 UTC (current data, **not** a past-data restore: the Neon past-data picker would not accept a date). Recovery point given to the verifier: `2026-12-02T18:53:00Z` | Branch usable immediately on creation (Neon copy-on-write); verification took under 1 minute | Workflow **Restore drill (Neon point-in-time branch)**, run [46983762451](https://github.com/Progress21-tech/Kintovo/actions/runs/46983762451) at 5086c3e: both connections used the SQL-created `drill_readonly` role (server-enforced read-only, no superuser); migrations match production; schema matches production; foreign keys with no orphans; newest change no later than the recovery point; stored-file SHA-256; ledger journals balanced; append-only counts; `prisma migrate status` clean | **PASS** (expected warning: audit logs identical to production, because the copy is current data) | Founder, with Claude Code |

## Notes on the 2026-12-02 drill

- Two earlier attempts failed safely before any check could be trusted: run 46944724140 (secret `PRODUCTION_READONLY_URL` missing) and run 46963545988 (both URLs used the owner role `neondb_owner`, which the verifier refuses). The data checks in that second run passed, but it is not counted.
- This proves a Neon branch of production is complete and consistent and can be verified with read-only credentials. It does **not** prove recovery to an earlier moment. A past-data branch drill (Neon **New branch → Past data**, never **Restore** on production) is still recommended.
- The independent backup drill, **Restore drill (database backup)** (`pg_dump` and restore outside Neon), has not been run against production yet.
- After the drill: delete the `RESTORE_DRILL_URL` secret and the drill branch in Neon. Keep `PRODUCTION_READONLY_URL` and the `drill_readonly` role for the monthly drill.
