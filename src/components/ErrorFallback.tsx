"use client";

import Link from "next/link";
import { useEffect, useTransition } from "react";

export type ErrorBoundaryProps = {
  error: Error & { digest?: string };
  // Next.js 16.3+ passes `retry`; earlier 16.x releases passed `unstable_retry`, and all
  // versions pass `reset`. Accept each so a framework upgrade cannot break "Try again".
  retry?: () => void;
  unstable_retry?: () => void;
  reset?: () => void;
};

export function retryHandler({ retry, unstable_retry, reset }: ErrorBoundaryProps) {
  const fn = retry ?? unstable_retry ?? reset;
  return () => (fn ? fn() : window.location.reload());
}

/**
 * Logs the failure reference to the browser console. The server log carries the same digest.
 * Errors without a digest happened in the browser, so they are also sent to Sentry when it is
 * configured; errors with a digest were already reported by the server (instrumentation.ts).
 */
export function useReportError(error: ErrorBoundaryProps["error"], scope: string) {
  useEffect(() => {
    console.error(`[Kintovo] ${scope} failed`, { digest: error.digest, path: window.location.pathname });
    if (!error.digest && process.env.NEXT_PUBLIC_SENTRY_DSN) {
      void import("@sentry/nextjs").then((Sentry) => Sentry.captureException(error, { tags: { scope } }));
    }
  }, [error, scope]);
}

/** Shared fallback body for route error boundaries. */
export function ErrorFallback(props: ErrorBoundaryProps & { scope: string; homeHref: string; homeLabel: string; className?: string }) {
  useReportError(props.error, props.scope);
  const [retrying, startRetry] = useTransition();
  return <div className={props.className ?? "auth-card"} role="alert">
    <h1>We couldn’t load this page.</h1>
    <p>Please try again. If the problem continues, share the reference below with Kintovo support so the failure can be traced.</p>
    {props.error.digest && <p className="field-note">Reference: {props.error.digest}</p>}
    <div className="inline-form">
      <button className="button button-primary" disabled={retrying} aria-busy={retrying} onClick={() => startRetry(retryHandler(props))}>{retrying ? "Retrying…" : "Try again"}</button>
      <Link className="button button-secondary" href={props.homeHref}>{props.homeLabel}</Link>
    </div>
  </div>;
}
