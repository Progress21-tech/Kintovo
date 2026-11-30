"use client";

import { ErrorFallback, type ErrorBoundaryProps } from "@/components/ErrorFallback";

export default function ErrorPage(props: ErrorBoundaryProps) {
  return <main className="auth-page">
    <section className="auth-main">
      <ErrorFallback {...props} scope="Application route" homeHref="/" homeLabel="Go to home" />
    </section>
  </main>;
}
