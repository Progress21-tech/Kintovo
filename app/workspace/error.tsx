"use client";

import { ErrorFallback, type ErrorBoundaryProps } from "@/components/ErrorFallback";

/**
 * Catches failures in a workspace page while keeping the workspace layout (top bar and
 * sidebar) in place, so the user can retry or move to another section.
 */
export default function WorkspaceError(props: ErrorBoundaryProps) {
  return <main className="app-main">
    <ErrorFallback {...props} className="panel panel-content" scope="Workspace page" homeHref="/workspace" homeLabel="Back to workspace" />
  </main>;
}
