import type { ErrorEvent } from "@sentry/nextjs";

/**
 * Shared Sentry options for the server and the browser. Sentry stays off unless a DSN is
 * configured (SENTRY_DSN on the server, NEXT_PUBLIC_SENTRY_DSN in the browser).
 *
 * Privacy: no cookies, request headers, request bodies or query strings are sent. Query
 * strings can carry password-reset and invitation tokens; bodies can carry personal data.
 */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.headers;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = event.request.url.split("?")[0];
  }
  for (const crumb of event.breadcrumbs ?? []) {
    const url = crumb.data?.url;
    if (typeof url === "string") crumb.data!.url = url.split("?")[0];
  }
  return event;
}

export function sentryOptions(dsn: string | undefined) {
  return {
    dsn,
    enabled: Boolean(dsn),
    environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    // 10% of requests are traced for performance; errors are always captured.
    tracesSampleRate: Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? 0.1),
    sendDefaultPii: false,
    beforeSend: scrubEvent,
  };
}
