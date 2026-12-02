import { NextResponse } from "next/server";
import { jobFreshness } from "@/server/ops";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Scheduled-job heartbeat for an external uptime monitor (docs/monitoring-setup.md).
 * 200 when every job has completed a run within its window; 503 when one is late, has never
 * run, or its last run failed. System health alerts are themselves sent by a scheduled job,
 * so this is the signal that still works when the jobs stop. Only job names and states are
 * returned: no counts, errors or timestamps.
 */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const jobs = await jobFreshness();
    const healthy = jobs.every((item) => item.state === "ok");
    return NextResponse.json({ status: healthy ? "ok" : "attention", jobs: Object.fromEntries(jobs.map((item) => [item.job, item.state])) }, { status: healthy ? 200 : 503, headers });
  } catch {
    return NextResponse.json({ status: "unavailable" }, { status: 503, headers });
  }
}
