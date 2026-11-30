import { NextResponse } from "next/server";
import { db } from "@/server/db";
import { getSchemaStatus } from "@/server/schema-status";

export const runtime = "nodejs";

/**
 * Liveness and readiness. `database` is whether a query succeeds; `schema` is whether the
 * database has every migration this build expects. A database that is reachable but behind
 * on migrations makes pages fail, so it is reported as 503 for uptime monitors.
 */
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    console.error("[Kintovo health] database unreachable", { error: error instanceof Error ? error.message : String(error) });
    return NextResponse.json({ status: "unavailable", database: "unreachable" }, { status: 503, headers });
  }
  const schema = await getSchemaStatus();
  if (schema === "behind" || schema === "failed_migration") {
    console.error("[Kintovo health] database schema does not match this build", { schema });
    return NextResponse.json({ status: "degraded", database: "ok", schema }, { status: 503, headers });
  }
  return NextResponse.json({ status: "ok", database: "ok", schema }, { headers });
}
