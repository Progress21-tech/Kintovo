import { NextResponse } from "next/server";
import { sandboxCallsAllowed } from "@/server/finance/escrow-provider";
import { ingestSandboxProviderEvent } from "@/server/finance/provider-events";

export const runtime = "nodejs";

/**
 * Paystack SANDBOX webhook (Stage 5B). Disabled unless PAYSTACK_SANDBOX_ENABLED=true, and always
 * disabled in production unless KINTOVO_PRODUCTION_SANDBOX=true. The body is only a hint: every event is confirmed through Paystack's
 * verify or refund API before anything changes. Live webhooks need a separate founder approval.
 */
export async function POST(request: Request) {
  if (process.env.PAYSTACK_SANDBOX_ENABLED !== "true" || !sandboxCallsAllowed()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return NextResponse.json({ error: "Webhook body too large." }, { status: 413 });
  const result = await ingestSandboxProviderEvent({ provider: "PAYSTACK", rawBody, headers: request.headers });
  return NextResponse.json({ outcome: result.outcome }, { status: result.status });
}
