// Applies pending migrations to a PREVIEW deployment's own Neon branch during its Vercel build,
// so a pull request that adds a migration can be tested on its preview (docs/environments-setup.md).
//
// Runs only when BOTH are true:
//   - VERCEL_ENV is "preview" (set by Vercel), and
//   - MIGRATE_ON_PREVIEW_BUILD is "true" (set by the owner in the Preview environment ONLY, after
//     enabling Neon branches for previews; otherwise Preview would point at production).
// It never runs for production builds: production migrations go through the GitHub workflow.
import { spawnSync } from "node:child_process";

const env = process.env.VERCEL_ENV;
if (env !== "preview" || process.env.MIGRATE_ON_PREVIEW_BUILD !== "true") {
  console.log(`[preview-migrate] skipped (VERCEL_ENV=${env ?? "unset"}, MIGRATE_ON_PREVIEW_BUILD=${process.env.MIGRATE_ON_PREVIEW_BUILD ?? "unset"})`);
  process.exit(0);
}

// The Neon integration provides DATABASE_URL (pooled) and DATABASE_URL_UNPOOLED (direct) per branch.
const direct = process.env.DATABASE_URL_UNPOOLED || process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!direct) {
  console.error("[preview-migrate] no database URL for this preview; refusing to continue.");
  process.exit(1);
}
const host = (() => { try { return new URL(direct).hostname; } catch { return "unparseable"; } })();
console.log(`[preview-migrate] applying migrations to the preview branch database at ${host}`);
const result = spawnSync("npx", ["prisma", "migrate", "deploy"], { stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, DIRECT_URL: direct, CHECKPOINT_DISABLE: "1" } });
process.exit(result.status ?? 1);
