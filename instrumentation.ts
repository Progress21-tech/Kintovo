import type { Instrumentation } from "next";

/**
 * Structured log line for every unhandled server error (page render, Server Action or
 * route handler). The `digest` matches the "Reference" shown on the error page, and
 * `requestId` matches the request in the Vercel dashboard, so a user report can be traced
 * to its log line. Prisma codes P2021/P2022 mean a table/column is missing: the database
 * is behind on migrations (see /api/health).
 *
 * Query strings are dropped because they can carry reset and invitation tokens, and no
 * headers other than the request id are logged.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const err = error as { message?: unknown; name?: unknown; digest?: unknown; code?: unknown; meta?: unknown };
  const header = (name: string) => { const value = request.headers[name]; return Array.isArray(value) ? value[0] : value; };
  console.error(JSON.stringify({
    level: "error",
    event: "request_failed",
    digest: typeof err?.digest === "string" ? err.digest : undefined,
    requestId: header("x-vercel-id") ?? header("x-request-id"),
    method: request.method,
    path: request.path.split("?")[0],
    routePath: context.routePath,
    routeType: context.routeType,
    errorName: typeof err?.name === "string" ? err.name : undefined,
    errorCode: typeof err?.code === "string" ? err.code : undefined,
    message: typeof err?.message === "string" ? err.message.slice(0, 500) : String(error).slice(0, 500),
  }));
};
