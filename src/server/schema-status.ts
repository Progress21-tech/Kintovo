import { db } from "@/server/db";

/**
 * The newest migration folder in prisma/migrations. The application code in this build
 * expects the database to include it. `src/server/reliability-audit.test.ts` fails if a
 * migration is added without updating this value.
 *
 * Production migrations are applied by the "Apply database migrations to Neon" GitHub
 * workflow, not by the Vercel build. If that workflow is not run after a deploy, pages
 * that read new tables or columns fail with the generic error page. /api/health reports
 * `schema: "behind"` in that state so it can be detected before users find it.
 */
export const EXPECTED_LATEST_MIGRATION = "20261203120000_stage5a_financial_foundation";

export type SchemaStatus = "current" | "behind" | "failed_migration" | "unknown";

export async function getSchemaStatus(): Promise<SchemaStatus> {
  try {
    const rows = await db.$queryRaw<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]>`
      SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`;
    if (rows.some((row) => !row.finished_at && !row.rolled_back_at)) return "failed_migration";
    const applied = new Set(rows.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => row.migration_name));
    return applied.has(EXPECTED_LATEST_MIGRATION) ? "current" : "behind";
  } catch {
    // The migrations table is missing or unreadable (for example, a database created by `db push`).
    return "unknown";
  }
}
