#!/usr/bin/env node
// Migration safety gate. Migrations are applied to production automatically when they reach
// main (.github/workflows/migrate-neon.yml), so this runs in CI and again in that workflow
// before anything is applied.
//
// 1. Destructive statements (DROP, TRUNCATE, DELETE, a column type change, SET NOT NULL, a
//    rename) are refused in migrations newer than BASELINE unless the file contains a line
//      -- kintovo: destructive-approved <who and why>
//    Expand/contract (database-architecture.md §6): add first, remove in a later release once
//    nothing uses the old shape, and only with that line.
// 2. With a base commit (`node scripts/check-migrations.mjs <base-sha>`), an already committed
//    migration must not be edited, renamed or deleted: production has applied it, and Prisma
//    would no longer match its history.
//
// Exit code 1 with a readable reason on any problem. Prints file names only.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const BASELINE = "20261202150000"; // migrations up to this one were reviewed before the gate existed
const dir = path.resolve(import.meta.dirname, "../prisma/migrations");
const rules = [
  [/\bDROP\s+(TABLE|COLUMN|TYPE|SCHEMA|INDEX|CONSTRAINT|VIEW|FUNCTION|TRIGGER|EXTENSION)\b/i, "drops an object"],
  [/\bTRUNCATE\b/i, "truncates a table"],
  [/\bDELETE\s+FROM\b/i, "deletes rows"],
  [/\bALTER\s+COLUMN\s+"?\w+"?\s+(SET\s+DATA\s+)?TYPE\b/i, "changes a column type"],
  [/\bSET\s+NOT\s+NULL\b/i, "makes a column required (fails or locks if rows have nulls)"],
  [/\bRENAME\s+(COLUMN|TO)\b/i, "renames an object (breaks the running code)"],
  [/\bALTER\s+TYPE\s+"?\w+"?\s+RENAME\b/i, "renames an enum value"],
];
const APPROVAL = /^--\s*kintovo:\s*destructive-approved\s+\S/m;

/** Removes SQL comments, so a statement mentioned in a comment is not flagged. */
const stripComments = (sql) => sql.replace(/--[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

export function checkMigrationSql(sql) {
  if (APPROVAL.test(sql)) return [];
  const body = stripComments(sql);
  return rules.filter(([pattern]) => pattern.test(body)).map(([, reason]) => reason);
}

function main() {
  const problems = [];
  const migrations = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  for (const name of migrations) {
    if (!/^\d{14}_/.test(name)) { problems.push(`${name}: folder name must start with a 14-digit timestamp`); continue; }
    const file = path.join(dir, name, "migration.sql");
    if (!existsSync(file)) { problems.push(`${name}: migration.sql is missing`); continue; }
    if (name.slice(0, 14) <= BASELINE) continue;
    for (const reason of checkMigrationSql(readFileSync(file, "utf8"))) problems.push(`${name}: ${reason}. Split it into expand/contract steps, or add "-- kintovo: destructive-approved <who and why>" after review.`);
  }

  const base = process.argv[2];
  if (base && !/^0+$/.test(base)) {
    let changes = "";
    try {
      changes = execFileSync("git", ["diff", "--name-status", `${base}...HEAD`, "--", "prisma/migrations"], { encoding: "utf8" });
    } catch {
      console.log(`Base commit ${base} is not available; skipped the edited-migration check.`);
    }
    for (const line of changes.split("\n").filter(Boolean)) {
      const [status, ...paths] = line.split("\t");
      if (status === "A" || paths.every((p) => p.endsWith("migration_lock.toml"))) continue;
      problems.push(`${paths.join(" -> ")}: an existing migration was ${status.startsWith("R") ? "renamed" : status === "D" ? "deleted" : "edited"}. Applied migrations must not change; add a new migration instead.`);
    }
  }

  if (problems.length) {
    console.error(`Migration check failed:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`Migration check passed (${migrations.length} migrations; destructive statements checked after ${BASELINE}).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) main();
