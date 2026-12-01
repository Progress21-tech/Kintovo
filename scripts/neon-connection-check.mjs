// Finds a database URL that the migration workflow can actually connect to, and reports the
// real connection error for each candidate. Prisma's P1001 ("can't reach database server")
// hides the cause; node-postgres reports it (timeout, DNS, TLS, authentication, endpoint).
//
// Usage: node scripts/neon-connection-check.mjs <url> [<url> ...]
// Prints only host names and error codes/messages, never credentials. On success, appends
// DATABASE_URL and DIRECT_URL for the first working URL to $GITHUB_ENV (when set) and exits 0.
import { appendFileSync } from "node:fs";
import pg from "pg";

const candidates = process.argv.slice(2).filter(Boolean);
const ATTEMPTS = 3;
const WAIT_MS = 15_000;

function describe(raw) {
  try { const url = new URL(raw); return `${url.hostname}:${url.port || 5432} (sslmode=${url.searchParams.get("sslmode") ?? "unset"})`; }
  catch { return "an unparseable URL"; }
}

// node-postgres does not understand libpq's channel_binding option; drop it for the probe only.
function forPg(raw) {
  const url = new URL(raw);
  url.searchParams.delete("channel_binding");
  url.searchParams.delete("connect_timeout");
  return url.toString();
}

async function probe(raw) {
  const client = new pg.Client({ connectionString: forPg(raw), connectionTimeoutMillis: 30_000 });
  const started = Date.now();
  try {
    await client.connect();
    const { rows } = await client.query(`SELECT current_setting('server_version') AS version,
      (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS applied,
      (SELECT max(migration_name) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) AS latest`);
    console.log(`  connected in ${Date.now() - started} ms; PostgreSQL ${rows[0].version}; ${rows[0].applied} migrations applied, latest ${rows[0].latest}`);
    return true;
  } catch (error) {
    console.log(`  failed after ${Date.now() - started} ms: ${error.code ?? "no code"} ${String(error.message).split("\n")[0]}`);
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

const seen = new Set();
for (const raw of candidates) {
  if (seen.has(raw)) continue;
  seen.add(raw);
  console.log(`Trying ${describe(raw)}`);
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (await probe(raw)) {
      if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `DATABASE_URL=${raw}\nDIRECT_URL=${raw}\n`);
      console.log(`Using ${describe(raw)} for migrations.`);
      process.exit(0);
    }
    if (attempt < ATTEMPTS) { console.log(`  waiting ${WAIT_MS / 1000}s for the database to wake`); await new Promise((r) => setTimeout(r, WAIT_MS)); }
  }
}
console.log("No candidate URL could connect. Check the NEON_DIRECT_URL secret, the Neon project's IP Allow settings, and whether the compute is suspended.");
process.exit(1);
