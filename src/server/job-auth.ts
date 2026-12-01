import { timingSafeEqual } from "node:crypto";

function matches(supplied: string, secret: string | undefined) {
  if (!secret || secret.length < 16 || supplied.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(supplied), Buffer.from(secret));
}

/**
 * Scheduled job routes accept JOB_SECRET (external cron services) or CRON_SECRET (sent
 * automatically by Vercel Cron as `Authorization: Bearer <secret>`). Comparison is
 * constant-time, and secrets shorter than 16 characters are rejected outright.
 */
export function isAuthorisedJobRequest(request: Request) {
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  return matches(supplied, process.env.JOB_SECRET) || matches(supplied, process.env.CRON_SECRET);
}
