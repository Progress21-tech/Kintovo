#!/usr/bin/env node
// Verifies a Neon branch recovered from history ("New branch → Past data") against production.
// docs/restore-drill-plan-2026-12-02.md. READ-ONLY on both databases: every session is set to
// default_transaction_read_only, and nothing is written.
//
//   node scripts/restore-drill-branch.mjs <recovered-url> <production-url> <recovery-timestamp-rfc3339>
//
// Checks on the recovered branch:
//   1. Migrations: every applied migration finished, and the list is a prefix of this repository's.
//   2. Schema: tables, columns, indexes and constraints match production (differences are listed;
//      they are expected only if a migration was applied after the recovery point).
//   3. Referential integrity: no orphaned foreign-key rows.
//   4. Recovery point: the newest createdAt/updatedAt in the branch is not after the requested
//      timestamp; reports how close it is (the achieved recovery point).
//   5. Stored file bytes match their recorded SHA-256; the shadow ledger balances per asset.
//   6. Append-only tables (AuditLog, JournalEntry, LedgerPosting) have no more rows than production.
//
// Output: table and check names with pass/fail only, plus timings. No row counts, no data and
// no connection strings, because GitHub Actions logs for this repository are public.
import { appendFileSync, readdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";

const [recoveredUrl, productionUrl, timestamp] = process.argv.slice(2);
if (!recoveredUrl || !productionUrl || !timestamp || Number.isNaN(Date.parse(timestamp))) {
  console.error("Usage: restore-drill-branch.mjs <recovered-url> <production-url> <recovery-timestamp-rfc3339>");
  process.exit(2);
}
const target = new Date(timestamp);
const q = (name) => `"${name.replace(/"/g, '""')}"`;

async function connect(url) {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 60_000, statement_timeout: 120_000 });
  await client.connect();
  await client.query("SET default_transaction_read_only = on");
  return client;
}

async function schema(client) {
  const columns = (await client.query(`SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, 2`)).rows
    .map((r) => `${r.table_name}.${r.column_name} ${r.data_type} ${r.is_nullable}`);
  const indexes = (await client.query(`SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1`)).rows.map((r) => r.indexdef);
  const constraints = (await client.query(`SELECT conrelid::regclass::text || ' ' || conname || ' ' || pg_get_constraintdef(oid) AS c FROM pg_constraint WHERE connamespace = 'public'::regnamespace ORDER BY 1`)).rows.map((r) => r.c);
  return { columns, indexes, constraints };
}

const diff = (a, b) => ({ missing: b.filter((x) => !a.includes(x)), extra: a.filter((x) => !b.includes(x)) });

async function main() {
  const started = Date.now();
  const failures = [];
  const notes = [];
  const recovered = await connect(recoveredUrl);
  const production = await connect(productionUrl);
  try {
    // 0. Safeguards. Sessions are read-only either way; this reports whether the credentials could
    // write at all (a read-only role is the stronger guarantee), and refuses if the "recovered"
    // connection is in fact the production database.
    // Server-enforced read-only: the role itself must not be able to change data or schema. The
    // read-only session above is a second layer, not a substitute. RESTORE_DRILL_ALLOW_WRITABLE_ROLES=1
    // exists only for local tests against a development database; no workflow sets it.
    const allowWritable = process.env.RESTORE_DRILL_ALLOW_WRITABLE_ROLES === "1";
    for (const [label, client] of [["recovered branch", recovered], ["production", production]]) {
      const r = (await client.query(`
        SELECT current_setting('default_transaction_read_only') AS read_only,
               r.rolsuper OR r.rolcreaterole OR r.rolcreatedb OR r.rolbypassrls AS powerful,
               EXISTS (SELECT 1 FROM pg_roles s WHERE s.rolname = 'neon_superuser' AND pg_has_role(current_user, s.oid, 'MEMBER')) AS neon_superuser,
               has_schema_privilege(current_user, 'public', 'CREATE') OR has_database_privilege(current_user, current_database(), 'CREATE') AS can_create,
               EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
                       AND has_table_privilege(current_user, c.oid, 'INSERT, UPDATE, DELETE, TRUNCATE')) AS can_write
        FROM pg_roles r WHERE r.rolname = current_user`)).rows[0];
      if (r.read_only !== "on") failures.push(`${label}: session is not read-only`);
      const problems = [r.powerful && "has superuser, create-role, create-database or bypass-RLS rights", r.neon_superuser && "is a member of neon_superuser", r.can_create && "can create objects", r.can_write && "can modify table data"].filter(Boolean);
      if (!problems.length) notes.push(`${label}: server-enforced read-only role`);
      else if (allowWritable) notes.push(`${label}: role ${problems.join(", ")} (allowed only for local testing)`);
      else failures.push(`${label}: the database role ${problems.join(", ")}. Use the SQL-created read-only role (plan §6).`);
    }
    // The workflow refuses the same endpoint; as a second guard, compare the audit logs, which differ
    // as soon as production has written anything after the recovery point.
    const [ra, pa] = await Promise.all([recovered, production].map(async (c) => (await c.query(`SELECT max("createdAt")::text AS m, count(*)::text AS n FROM "AuditLog"`)).rows[0]));
    if (ra.m === pa.m && ra.n === pa.n) notes.push("WARNING: the recovered branch and production have identical audit logs. Either production wrote nothing after the recovery point, or both URLs point at the same database. Confirm the URLs before trusting this run.");

    // 1. Migrations
    const expected = readdirSync(path.resolve(import.meta.dirname, "../prisma/migrations"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    const applied = (await recovered.query(`SELECT migration_name, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name`)).rows;
    const done = applied.filter((r) => r.finished_at && !r.rolled_back_at).map((r) => r.migration_name).sort();
    if (applied.some((r) => !r.finished_at && !r.rolled_back_at)) failures.push("the recovered branch records a migration that failed part-way");
    if (done.some((name) => !expected.includes(name))) failures.push("the recovered branch has a migration this repository does not know");
    const behind = expected.filter((name) => !done.includes(name));
    if (behind.join() !== expected.slice(expected.length - behind.length).join()) failures.push("applied migrations are not a prefix of the repository's migrations");
    notes.push(behind.length ? `migrations after the recovery point (not yet applied on the branch): ${behind.join(", ")}` : "every repository migration is applied on the branch");

    // 2. Schema compared with production
    const [rs, ps] = await Promise.all([schema(recovered), schema(production)]);
    for (const part of ["columns", "indexes", "constraints"]) {
      const d = diff(rs[part], ps[part]);
      if (d.missing.length || d.extra.length) {
        const detail = `${part}: ${d.missing.length} only in production, ${d.extra.length} only in the branch`;
        if (behind.length) notes.push(`${detail} (expected: migrations after the recovery point)`); else failures.push(detail);
      }
    }

    // 3. Foreign keys: count orphans for every FK constraint
    const fks = (await recovered.query(`
      SELECT c.conname, cl.relname AS child, pl.relname AS parent,
             array_agg(ca.attname::text ORDER BY k.ord) AS child_cols, array_agg(pa.attname::text ORDER BY k.ord) AS parent_cols
      FROM pg_constraint c
      JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_class pl ON pl.oid = c.confrelid
      CROSS JOIN LATERAL unnest(c.conkey, c.confkey) WITH ORDINALITY AS k(child_att, parent_att, ord)
      JOIN pg_attribute ca ON ca.attrelid = c.conrelid AND ca.attnum = k.child_att
      JOIN pg_attribute pa ON pa.attrelid = c.confrelid AND pa.attnum = k.parent_att
      WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
      GROUP BY c.conname, cl.relname, pl.relname`)).rows;
    let orphanConstraints = 0;
    for (const fk of fks) {
      const notNull = fk.child_cols.map((col) => `c.${q(col)} IS NOT NULL`).join(" AND ");
      const join = fk.child_cols.map((col, i) => `p.${q(fk.parent_cols[i])} = c.${q(col)}`).join(" AND ");
      const orphans = Number((await recovered.query(`SELECT count(*) AS n FROM public.${q(fk.child)} c WHERE ${notNull} AND NOT EXISTS (SELECT 1 FROM public.${q(fk.parent)} p WHERE ${join})`)).rows[0].n);
      if (orphans) { orphanConstraints += 1; failures.push(`orphaned rows for foreign key ${fk.conname} (${fk.child} → ${fk.parent})`); }
    }
    notes.push(`foreign keys checked: ${fks.length}, with orphans: ${orphanConstraints}`);

    // 4. Recovery point achieved
    const timeColumns = (await recovered.query(`SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' AND column_name IN ('createdAt', 'updatedAt') AND data_type LIKE 'timestamp%'`)).rows;
    let newest = null;
    for (const { table_name, column_name } of timeColumns) {
      const value = (await recovered.query(`SELECT max(${q(column_name)}) AS m FROM public.${q(table_name)}`)).rows[0].m;
      if (value && (!newest || value > newest)) newest = value;
    }
    // Prisma stores timestamp(3) without time zone in UTC; pg returns it as local time, so rebuild as UTC.
    const newestUtc = newest ? new Date(Date.UTC(newest.getFullYear(), newest.getMonth(), newest.getDate(), newest.getHours(), newest.getMinutes(), newest.getSeconds(), newest.getMilliseconds())) : null;
    if (newestUtc && newestUtc.getTime() > target.getTime() + 1000) failures.push(`the branch contains changes after the requested recovery point (${newestUtc.toISOString()} > ${target.toISOString()})`);
    notes.push(newestUtc ? `newest change in the branch: ${newestUtc.toISOString()} (requested ${target.toISOString()}; ${Math.round((target - newestUtc) / 60000)} min before it)` : "no timestamped rows found");

    // 5. Stored files and ledger
    const files = (await recovered.query(`
      SELECT count(*) FILTER (WHERE s."key" IS NOT NULL) AS checked,
             count(*) FILTER (WHERE s."key" IS NOT NULL AND encode(sha256(s."bytes"), 'hex') <> f."sha256") AS corrupt,
             count(*) FILTER (WHERE s."key" IS NULL AND f."storageProvider" = 'LEGACY') AS legacy_elsewhere,
             count(*) FILTER (WHERE f."storageProvider" = 'S3') AS in_object_storage
      FROM "FileAsset" f LEFT JOIN "StoredObject" s ON s."key" = f."storageKey"`)).rows[0];
    if (Number(files.corrupt)) failures.push(`${files.corrupt} stored file(s) do not match their recorded SHA-256`);
    notes.push(`files in the database verified by SHA-256: ${files.checked}; files in object storage (database checks do not cover their bytes; see plan §8): ${files.in_object_storage}; legacy files without bytes in the database: ${files.legacy_elsewhere}`);
    const unbalanced = Number((await recovered.query(`SELECT count(*) AS n FROM (SELECT "journalEntryId", "assetCode" FROM "LedgerPosting" GROUP BY 1, 2 HAVING sum("amountMinor") <> 0) t`)).rows[0].n);
    if (unbalanced) failures.push(`${unbalanced} ledger journal(s) do not balance`);

    // 6. Append-only tables cannot have more rows than production
    for (const table of ["AuditLog", "JournalEntry", "LedgerPosting"]) {
      const [r, p] = await Promise.all([recovered, production].map(async (c) => Number((await c.query(`SELECT count(*) AS n FROM public.${q(table)}`)).rows[0].n)));
      if (r > p) failures.push(`${table} has more rows in the branch than in production (should be impossible for an append-only table)`);
    }
  } finally {
    await Promise.all([recovered.end(), production.end()]);
  }

  const seconds = Math.round((Date.now() - started) / 1000);
  const summary = failures.length ? `FAIL\n- ${failures.join("\n- ")}` : "PASS: recovered branch is consistent (migrations, schema, foreign keys, recovery point, files, ledger).";
  console.log([summary, ...notes.map((n) => `  ${n}`), `  verification took ${seconds}s`].join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Recovered branch check\n\n${summary.replace(/\n/g, "\n\n")}\n\n${notes.map((n) => `- ${n}`).join("\n")}\n- verification took ${seconds}s\n`);
  if (failures.length) process.exit(1);
}

await main();
