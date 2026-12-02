/**
 * The public origin of this deployment, for links that leave the site: verification and
 * password-reset emails, invitations, notification emails and campaign referral links.
 *
 * Order: AUTH_URL (the canonical domain, for example https://kintovo.xyz, the same value
 * Auth.js uses) → the Vercel deployment's own address (Preview deployments leave AUTH_URL unset)
 * → http://localhost:3000 in development only.
 *
 * In production a missing, malformed or non-HTTPS origin is an error, not a silent fallback, so
 * an email never carries a localhost or plain-HTTP link.
 */
export function appOrigin(env: Record<string, string | undefined> = process.env): string {
  const production = env.NODE_ENV === "production";
  const configured = env.AUTH_URL?.trim();
  if (configured) {
    let url: URL;
    try { url = new URL(configured); } catch { throw new Error("AUTH_URL is not a valid URL."); }
    if (production && (url.protocol !== "https:" || isLocal(url.hostname))) throw new Error("AUTH_URL must be the public HTTPS address in production.");
    return url.origin;
  }
  const vercelHost = env.VERCEL_URL?.trim();
  if (vercelHost) return `https://${vercelHost.replace(/^https?:\/\//, "").replace(/\/.*$/, "")}`;
  if (production) throw new Error("AUTH_URL is not set. Set it to the public HTTPS address, for example https://kintovo.xyz.");
  return "http://localhost:3000";
}

/** An absolute link to a path on this site. Only same-site paths are accepted. */
export function absoluteUrl(path: string, env: Record<string, string | undefined> = process.env): string {
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) throw new Error("absoluteUrl expects a path on this site, starting with a single /.");
  return new URL(path, appOrigin(env)).toString();
}

function isLocal(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname.endsWith(".local");
}

/**
 * Redirect rules that send page visits on any other host (kintovo.vercel.app, www, deployment
 * URLs) to the canonical domain, so sign-in cookies and Google OAuth always use one origin.
 *
 * Off unless CANONICAL_HOST_REDIRECT=true, and only for Production builds on Vercel: turn it on
 * after https://kintovo.xyz is verified, never before (docs/custom-domain-setup.md).
 * API routes are never redirected: provider webhooks, cron jobs and health monitors keep working
 * on the old address until they are moved.
 */
export function canonicalHostRedirects(env: Record<string, string | undefined> = process.env) {
  if (env.CANONICAL_HOST_REDIRECT !== "true" || env.VERCEL_ENV !== "production" || !env.AUTH_URL) return [];
  const canonical = new URL(env.AUTH_URL);
  if (canonical.protocol !== "https:") return [];
  return [{
    source: "/:path((?!api(?:/|$)|monitoring(?:/|$)).*)",
    missing: [{ type: "host" as const, value: canonical.hostname.replace(/\./g, "\\.") }],
    destination: `${canonical.origin}/:path`,
    // Temporary (307) so browsers do not cache it while the domain change is being checked.
    permanent: false,
  }];
}
