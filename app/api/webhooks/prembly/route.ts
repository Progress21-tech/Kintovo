import { NextResponse } from "next/server";
import { sandboxCallsAllowed } from "@/server/finance/escrow-provider";
import { ingestSandboxProviderEvent } from "@/server/finance/provider-events";

export const runtime = "nodejs";

/**
 * Prembly SANDBOX webhook (Stage 5B): SDK (hosted liveness) session results. Disabled unless
 * PREMBLY_SANDBOX_ENABLED=true, and disabled in production unless KINTOVO_PRODUCTION_SANDBOX=true. Prembly signs with the PUBLIC
 * key, which does not prove origin, so every session is confirmed with the secret-key API.
 */
export async function POST(request: Request) {
  if (process.env.PREMBLY_SANDBOX_ENABLED !== "true" || !sandboxCallsAllowed()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const rawBody = await request.text();
  if (rawBody.length > 256_000) return NextResponse.json({ error: "Webhook body too large." }, { status: 413 });
  const result = await ingestSandboxProviderEvent({ provider: "PREMBLY", rawBody, headers: request.headers });
  // Prembly counts only HTTP 200 as delivered for non-workflow events; a 500 asks it to retry.
  return NextResponse.json({ outcome: result.outcome }, { status: result.status });
}
