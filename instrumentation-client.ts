/**
 * Browser error reporting. Sentry is loaded only when NEXT_PUBLIC_SENTRY_DSN is set, so
 * pages carry no monitoring code until it is configured. Events are sent to /monitoring on
 * this site (a rewrite to Sentry configured in next.config.ts), which keeps the Content
 * Security Policy's connect-src limited to this origin.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  void Promise.all([import("@sentry/nextjs"), import("@/lib/sentry-options")]).then(([Sentry, { sentryOptions }]) => {
    Sentry.init(sentryOptions(dsn));
  });
}
