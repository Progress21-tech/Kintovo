import { db } from "@/server/db";

/**
 * Operational signals (Stage 3): one way to report a handled failure, and a record of every
 * scheduled job run.
 *
 * - `reportError` writes one JSON log line and, when SENTRY_DSN is set, sends the exception
 *   to Sentry so a person is alerted. Use it wherever an error is caught and the user is shown a
 *   message, but someone still has to act (a provider result that needs reconciliation, a webhook that
 *   could not be recorded). Context must be identifiers only: never emails, tokens or bank data.
 * - `runJob` wraps a scheduled job: it times the job, records the outcome as an AuditLog row
 *   (`JOB_RUN`, entityType `Job`) and reports failures. `jobFreshness` reads those rows so
 *   System health and /api/health/jobs can tell when a job has stopped running.
 */

export type OpsContext = Record<string, string | number | boolean | null | undefined>;

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function reportError(event: string, error: unknown, context: OpsContext = {}) {
  console.error(JSON.stringify({ level: "error", event, ...context, message: errorMessage(error).slice(0, 500) }));
  if (!process.env.SENTRY_DSN) return;
  try {
    const Sentry = await import("@sentry/nextjs");
    Sentry.captureException(error instanceof Error ? error : new Error(errorMessage(error)), { tags: { event }, extra: context });
  } catch {
    // Monitoring must never break the operation it reports on.
  }
}

/** Scheduled jobs (vercel.json). `maxAgeHours` is how long after the last run it counts as late. */
export const JOBS = {
  notifications: { label: "Reminders, email and health alerts", schedule: "daily 07:00 UTC", maxAgeHours: 26 },
  outbox: { label: "Background queue, cleanup and ledger", schedule: "daily 07:30 UTC", maxAgeHours: 26 },
} as const;
export type JobName = keyof typeof JOBS;
export type JobOutcome = "ok" | "partial" | "failed";

export async function recordJobRun(job: JobName, outcome: JobOutcome, durationMs: number, summary: Record<string, unknown>) {
  await db.auditLog.create({ data: { action: "JOB_RUN", entityType: "Job", entityId: job, metadata: JSON.parse(JSON.stringify({ outcome, durationMs, summary })) } });
}

/**
 * Runs a job body, records the run and returns its result. A thrown error is reported,
 * recorded as `failed` and rethrown, so the scheduler also sees a failed request. The body
 * marks partial failures by returning `{ outcome: "partial" }`.
 */
export async function runJob<T extends Record<string, unknown>>(job: JobName, body: () => Promise<T & { outcome?: JobOutcome }>): Promise<T> {
  const started = Date.now();
  try {
    const result = await body();
    const { outcome = "ok", ...summary } = result;
    await recordJobRun(job, outcome, Date.now() - started, summary).catch((error) => reportError("job_run_record_failed", error, { job }));
    console.info(JSON.stringify({ level: "info", event: "job_run", job, outcome, durationMs: Date.now() - started }));
    return summary as T;
  } catch (error) {
    await reportError("job_failed", error, { job, durationMs: Date.now() - started });
    await recordJobRun(job, "failed", Date.now() - started, { error: errorMessage(error).slice(0, 300) }).catch(() => {});
    throw error;
  }
}

/** Runs one step of a job; a failure is reported and returned instead of stopping the job. */
export async function jobStep<T>(job: JobName, step: string, fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (error) {
    await reportError("job_step_failed", error, { job, step });
    return { error: errorMessage(error).slice(0, 300) };
  }
}

export const stepFailed = (value: unknown) => Boolean(value && typeof value === "object" && "error" in value);

export type JobFreshness = { job: JobName; label: string; schedule: string; lastRunAt: Date | null; lastOutcome: JobOutcome | null; state: "ok" | "late" | "failed" | "never" };

export async function jobFreshness(now = new Date()): Promise<JobFreshness[]> {
  return Promise.all((Object.keys(JOBS) as JobName[]).map(async (job) => {
    const last = await db.auditLog.findFirst({ where: { entityType: "Job", entityId: job, action: "JOB_RUN" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, metadata: true } });
    const outcome = ((last?.metadata as { outcome?: JobOutcome } | null)?.outcome ?? null);
    const late = last ? now.getTime() - last.createdAt.getTime() > JOBS[job].maxAgeHours * 60 * 60 * 1000 : false;
    const state = !last ? "never" : late ? "late" : outcome === "failed" ? "failed" : "ok";
    return { job, label: JOBS[job].label, schedule: JOBS[job].schedule, lastRunAt: last?.createdAt ?? null, lastOutcome: outcome, state };
  }));
}
