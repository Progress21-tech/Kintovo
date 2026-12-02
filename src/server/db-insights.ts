import { db } from "@/server/db";

export type QueryStat = { query: string; calls: number; totalMs: number; meanMs: number; rows: number };

/**
 * The 10 most expensive queries by total execution time, from Postgres's pg_stat_statements
 * (database-architecture.md §4: measure before adding indexes or compute). Query text is
 * normalised by Postgres (literal values become $1, $2…), so no user data appears.
 * Returns enabled: false until the owner runs `CREATE EXTENSION pg_stat_statements;` once in
 * the Neon SQL editor (docs/operations-runbook.md).
 */
export async function topQueries(): Promise<{ enabled: true; rows: QueryStat[] } | { enabled: false; reason: string }> {
  try {
    const installed = await db.$queryRaw<{ present: boolean }[]>`SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_stat_statements') AS present`;
    if (!installed[0]?.present) return { enabled: false, reason: "pg_stat_statements is not enabled for this database." };
    const rows = await db.$queryRaw<{ query: string; calls: bigint; total: number; mean: number; rows: bigint }[]>`
      SELECT query, calls, total_exec_time AS total, mean_exec_time AS mean, rows
      FROM pg_stat_statements
      WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
      ORDER BY total_exec_time DESC
      LIMIT 10`;
    return { enabled: true, rows: rows.map((row) => ({ query: row.query.replace(/\s+/g, " ").slice(0, 400), calls: Number(row.calls), totalMs: Math.round(Number(row.total)), meanMs: Math.round(Number(row.mean) * 10) / 10, rows: Number(row.rows) })) };
  } catch (error) {
    return { enabled: false, reason: error instanceof Error ? error.message.slice(0, 200) : "Query statistics are unavailable." };
  }
}
