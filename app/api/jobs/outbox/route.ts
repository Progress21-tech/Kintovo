import { isAuthorisedJobRequest } from "@/server/job-auth";
import { processOutbox } from "@/server/outbox";
import { enqueueRecoverySweep } from "@/server/outbox-handlers";
import { cleanupUploadSessions } from "@/server/storage";
import { purgeExpiredRecords } from "@/server/housekeeping";
import { projectLedger } from "@/server/ledger-projector";
import { jobStep, runJob, stepFailed } from "@/server/ops";
import { retryFailedProviderEvents } from "@/server/finance/provider-events";
import { reconcileCollections } from "@/server/finance/collections";
import { sandboxProviders } from "@/server/finance/sandbox";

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
      // Stage 5B: retry provider webhooks that failed or were interrupted; reconcile sandbox
      // collections daily-ish (each run covers the last 2 days). Both are no-ops in production.
      const providerEvents = await jobStep("outbox", "retryProviderEvents", async (): Promise<Record<string, unknown>> => sandboxProviders().any ? retryFailedProviderEvents(50) : { skipped: true });
      const collections = await jobStep("outbox", "reconcileCollections", async (): Promise<Record<string, unknown>> => { if (!sandboxProviders().paystack) return { skipped: true }; const r = await reconcileCollections({ from: new Date(Date.now() - 2 * 86_400_000), to: new Date() }); return { checked: r.checked, issues: r.issues.length }; });
      const outcome = [uploads, housekeeping, ledger, providerEvents, collections].some(stepFailed) ? "partial" as const : "ok" as const;
      return { outcome, sweep, ...totals, uploads, housekeeping, ledger, providerEvents, collections };
    });
    return Response.json(result);
  } catch {
    return Response.json({ error: "The job failed. It has been reported." }, { status: 500 });
  }
}

export async function GET(request: Request) { return run(request); }
export async function POST(request: Request) { return run(request); }
