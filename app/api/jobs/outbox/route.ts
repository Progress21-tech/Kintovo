import { isAuthorisedJobRequest } from "@/server/job-auth";
import { processOutbox } from "@/server/outbox";
import { enqueueRecoverySweep } from "@/server/outbox-handlers";
import { cleanupUploadSessions } from "@/server/storage";
import { purgeExpiredRecords } from "@/server/housekeeping";
import { projectLedger } from "@/server/ledger-projector";
import { jobStep, runJob, stepFailed } from "@/server/ops";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Outbox job runner (ADR-004). Re-queues stuck Paga work, then processes due outbox events in
 * batches for up to about 45 seconds. Called by Vercel Cron (see vercel.json; GET with
 * `Authorization: Bearer $CRON_SECRET`) or by any scheduler using JOB_SECRET (POST).
 *
 * Each run is recorded (System health, /api/health/jobs). A failing cleanup, housekeeping or
 * ledger step is reported to Sentry and marks the run `partial` without stopping the others.
 */
async function run(request: Request) {
  if (!isAuthorisedJobRequest(request)) return Response.json({ error: "Unauthorised" }, { status: 401 });
  try {
    const result = await runJob("outbox", async () => {
      const started = Date.now();
      const sweep = await enqueueRecoverySweep();
      const totals = { claimed: 0, done: 0, retry: 0, dead: 0 };
      while (Date.now() - started < 45_000) {
        const batch = await processOutbox({ limit: 25 });
        totals.claimed += batch.claimed; totals.done += batch.done; totals.retry += batch.retry; totals.dead += batch.dead;
        if (batch.claimed < 25) break;
      }
      const uploads = await jobStep("outbox", "cleanupUploadSessions", cleanupUploadSessions);
      const housekeeping = await jobStep("outbox", "purgeExpiredRecords", purgeExpiredRecords);
      const ledger = await jobStep("outbox", "projectLedger", projectLedger);
      const outcome = [uploads, housekeeping, ledger].some(stepFailed) ? "partial" as const : "ok" as const;
      return { outcome, sweep, ...totals, uploads, housekeeping, ledger };
    });
    return Response.json(result);
  } catch {
    return Response.json({ error: "The job failed. It has been reported." }, { status: 500 });
  }
}

export async function GET(request: Request) { return run(request); }
export async function POST(request: Request) { return run(request); }
