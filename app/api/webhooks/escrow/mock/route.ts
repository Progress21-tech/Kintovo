import { NextResponse } from "next/server";
import { isProductionDeployment } from "@/server/finance/escrow-provider";
import { ingestProviderEvent } from "@/server/finance/provider-events";

export const runtime = "nodejs";

/**
 * Webhook endpoint for the Stage 5A mock escrow provider (development and tests only).
 * Disabled unless ESCROW_MOCK_WEBHOOKS=true, and always disabled in production. A real provider's
 * endpoint is Stage 5B work and needs written provider approval.
 */
export async function POST(request: Request) {
  if (process.env.ESCROW_MOCK_WEBHOOKS !== "true" || isProductionDeployment()) return NextResponse.json({ error: "Escrow webhooks are disabled." }, { status: 404 });
  const rawBody = await request.text();
  if (rawBody.length > 32_000) return NextResponse.json({ error: "Webhook body too large." }, { status: 413 });
  const result = await ingestProviderEvent({ provider: "MOCK", rawBody, headers: request.headers });
  return NextResponse.json({ outcome: result.outcome }, { status: result.status });
}
