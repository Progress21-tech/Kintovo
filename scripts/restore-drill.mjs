#!/usr/bin/env node
// Restore drill helper for .github/workflows/restore-drill.yml (docs/operations-runbook.md §1b).
//
//   node scripts/restore-drill.mjs snapshot <database-url> <out.json>
//       Postgres major version and exact row counts of every table in "public". Writes PG_MAJOR
//       to $GITHUB_ENV when present.
//   node scripts/restore-drill.mjs verify <restored-url> <before.json> <after.json>
//       Checks the restored copy: every table present, each row count between the production
//       counts taken before and after the dump, every migration in this repository applied and
//       none failed, stored file bytes matching their recorded SHA-256, and every ledger journal
//       balanced per asset.
//
// The repository is public, so output is limited to table names and pass/fail: no row counts,
// no data, no connection strings.
import { appendFileSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const [command, url, ...rest] = process.argv.slice(2);
const quote = (name) => `"${name.replace(/"/g, '""')}"`;

async function connect(connectionString) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 60_000 });
  await client.connect();
  return client;
}

async function tableCounts(client) {
  const tables = (await client.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`)).rows.map((row) => row.tablename);
  const counts = {};
  for (const table of tables) counts[table] = Number((await client.query(`SELECT count(*)::bigint AS n FROM public.${quote(table)}`)).rows[0].n);
  return counts;
}

async function snapshot() {
  const [out] = rest;
  const client = await connect(url);
  try {
    const major = Math.floor(Number((await client.query("SELECT current_setting('server_version_num') AS v")).rows[0].v) / 10000);
    const counts = await tableCounts(client);
    writeFileSync(out, JSON.stringify({ major, counts }));
    if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `PG_MAJOR=${major}\n`);
    console.log(`Snapshot: Postgres ${major}, ${Object.keys(counts).length} tables.`);
  } finally {
    await client.end();
  }
}

async function verify() {
  const [beforeFile, afterFile] = rest;
  const before = JSON.parse(readFileSync(beforeFile, "utf8")).counts;
  const after = JSON.parse(readFileSync(afterFile, "utf8")).counts;
  const client = await connect(url);
  const failures = [];
  const notes = [];
  try {
    const restored = await tableCounts(client);
    for (const table of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (!(table in restored)) { failures.push(`table ${table} is missing from the restored copy`); continue; }
      const low = Math.min(before[table] ?? 0, after[table] ?? 0);
      const high = Math.max(before[table] ?? 0, after[table] ?? 0);
      if (restored[table] < low || restored[table] > high) failures.push(`table ${table}: restored row count is outside what production had during the dump`);
    }

    const expected = readdirSync(path.resolve(import.meta.dirname, "../prisma/migrations"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const applied = (await client.query(`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations"`)).rows;
    const done = new Set(applied.filter((row) => row.finished_at && !row.rolled_back_at).map((row) => row.migration_name));
    const missing = expected.filter((name) => !done.has(name));
    if (missing.length) failures.push(`migrations not applied in the backup: ${missing.join(", ")}`);
    if (applied.some((row) => !row.finished_at && !row.rolled_back_at)) failures.push("the backup records a migration that failed part-way");

    // Files kept in Postgres (storageProvider LEGACY with the database driver): the bytes must
    // hash to the SHA-256 recorded when they were uploaded.
    const files = (await client.query(`
      SELECT count(*) FILTER (WHERE s."key" IS NOT NULL) AS checked,
             count(*) FILTER (WHERE s."key" IS NOT NULL AND encode(sha256(s."bytes"), 'hex') <> f."sha256") AS corrupt,
             count(*) FILTER (WHERE s."key" IS NULL) AS elsewhere
      FROM "FileAsset" f LEFT JOIN "StoredObject" s ON s."key" = f."storageKey"
      WHERE f."storageProvider" = 'LEGACY'`)).rows[0];
    if (Number(files.corrupt)) failures.push(`${files.corrupt} stored file(s) do not match their recorded SHA-256`);
    notes.push(`stored files verified by SHA-256: ${files.checked}`);
    if (Number(files.elsewhere)) notes.push(`legacy files whose bytes are not in the database (local disk or removed): ${files.elsewhere}`);

    const unbalanced = Number((await client.query(`
      SELECT count(*) AS n FROM (
        SELECT "journalEntryId", "assetCode" FROM "LedgerPosting" GROUP BY 1, 2 HAVING sum("amountMinor") <> 0
      ) t`)).rows[0].n);
    if (unbalanced) failures.push(`${unbalanced} ledger journal(s) do not balance in the restored copy`);
  } finally {
    await client.end();
  }

  const summary = failures.length
    ? `FAIL\n- ${failures.join("\n- ")}`
    : `PASS: ${Object.keys(before).length} tables restored with consistent row counts, every migration applied, ledger balanced.`;
  console.log([summary, ...notes.map((note) => `  ${note}`)].join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Restore check\n\n${summary.replace(/\n/g, "\n\n")}\n\n${notes.map((note) => `- ${note}`).join("\n")}\n`);
  if (failures.length) process.exit(1);
}

if (command === "snapshot") await snapshot();
else if (command === "verify") await verify();
else { console.error("Usage: restore-drill.mjs snapshot <url> <out.json> | verify <url> <before.json> <after.json>"); process.exit(2); }
