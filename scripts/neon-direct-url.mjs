#!/usr/bin/env node
// Prints the direct (unpooled) form of the Neon connection string in $NEON_SOURCE_URL: the
// "-pooler" host is replaced, channel_binding/pgbouncer removed, SSL required, and time allowed for
// a sleeping compute to wake. Used by the restore drill workflows so that each step derives the URL
// itself instead of sharing it through $GITHUB_ENV. The caller must mask the output
// (echo "::add-mask::$url") before using it, because it differs from the stored secret.
const value = process.env.NEON_SOURCE_URL;
if (!value) { console.error("NEON_SOURCE_URL is not set."); process.exit(1); }
const url = new URL(value);
url.hostname = url.hostname.replace("-pooler.", ".");
url.searchParams.delete("channel_binding");
url.searchParams.delete("pgbouncer");
url.searchParams.set("sslmode", "require");
url.searchParams.set("connect_timeout", "60");
process.stdout.write(url.toString());
