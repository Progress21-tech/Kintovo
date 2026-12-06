import { db } from "@/server/db";
import { sandboxCallsAllowed } from "@/server/finance/escrow-provider";

/**
 * Shared HTTP layer for external financial and identity providers (Stage 5B, sandbox only).
 *
 * - Every call is time-limited and classified: retryable (unavailable, rate limited) or not.
 * - Every call is written to ProviderCallLog: provider, operation, method, path WITHOUT the query
 *   string, our reference, HTTP status, outcome and duration. Never a request or response body,
 *   never a header, never a secret, never personal data.
 * - Sandbox guard: a provider client refuses to run in a production deployment (unless
 *   KINTOVO_PRODUCTION_SANDBOX=true, founder decision of 6 December 2026), and refuses any
 *   credential that is not a test credential. Live use needs a separate founder approval.
 */
export type Environment = "SANDBOX" | "LIVE";

export class ProviderConfigError extends Error {
  constructor(message: string) { super(message); this.name = "ProviderConfigError"; }
}
/** The provider could not be reached, timed out or returned 5xx. Safe to retry later. */
export class ProviderUnavailableError extends Error {
  constructor(message: string, readonly httpStatus?: number) { super(message); this.name = "ProviderUnavailableError"; }
}
/** HTTP 429. `waitSeconds` comes from the provider when it says how long to wait. */
export class ProviderRateLimitedError extends Error {
  constructor(message: string, readonly waitSeconds: number | null) { super(message); this.name = "ProviderRateLimitedError"; }
}
/** The provider rejected the request (4xx other than 429). Not retried unchanged. */
export class ProviderRejectedError extends Error {
  constructor(message: string, readonly httpStatus: number, readonly code: string | null) { super(message); this.name = "ProviderRejectedError"; }
}

/**
 * Refuses to build a provider client unless this is a sandbox: not a production deployment (or
 * the production sandbox is on),
 * explicitly enabled, and the key has the provider's documented test prefix.
 */
export function assertSandboxCredentials(input: { provider: string; enabled: boolean; key: string | undefined; testPrefix: string; livePrefixes: string[] }) {
  if (!sandboxCallsAllowed()) throw new ProviderConfigError(`${input.provider} sandbox integration is disabled in production (KINTOVO_PRODUCTION_SANDBOX is off). Live use needs a separate founder approval.`);
  if (!input.enabled) throw new ProviderConfigError(`${input.provider} sandbox integration is not enabled.`);
  const key = input.key ?? "";
  if (input.livePrefixes.some((prefix) => key.startsWith(prefix))) throw new ProviderConfigError(`${input.provider}: a LIVE key was supplied. Only sandbox (test) keys are allowed at this stage.`);
  if (!key.startsWith(input.testPrefix)) throw new ProviderConfigError(`${input.provider}: the configured key is not a sandbox key (expected the "${input.testPrefix}" prefix).`);
  return key;
}

export type CallInput = {
  provider: string;
  environment: Environment;
  operation: string;
  method: "GET" | "POST";
  baseUrl: string;
  path: string;
  query?: Record<string, string | number | undefined>;
  headers: Record<string, string>;
  body?: unknown;
  /** Our own reference for the call log (never personal data). */
  reference?: string | null;
  timeoutMs?: number;
};

export type CallResult = { httpStatus: number; json: Record<string, unknown> };

async function logCall(input: CallInput, entry: { httpStatus?: number; outcome: string; errorCode?: string | null; durationMs: number }) {
  try {
    await db.providerCallLog.create({ data: {
      provider: input.provider, environment: input.environment, operation: input.operation.slice(0, 80), method: input.method,
      path: input.path.split("?")[0].slice(0, 200), reference: input.reference?.slice(0, 200) ?? null,
      httpStatus: entry.httpStatus ?? null, outcome: entry.outcome.slice(0, 40), errorCode: entry.errorCode?.slice(0, 80) ?? null, durationMs: entry.durationMs,
    } });
  } catch {
    // The audit log must never break a financial operation; the outcome is still returned.
  }
}

/**
 * Makes one HTTP call. Returns the parsed JSON for 2xx and for 4xx bodies the caller wants to
 * interpret (`acceptStatuses`); throws the classified errors otherwise.
 */
export async function providerCall(input: CallInput, options: { acceptStatuses?: number[] } = {}): Promise<CallResult> {
  if (input.environment === "SANDBOX" && !sandboxCallsAllowed()) throw new ProviderConfigError(`${input.provider} sandbox calls are refused in production.`);
  const url = new URL(input.path, input.baseUrl);
  for (const [name, value] of Object.entries(input.query ?? {})) if (value !== undefined) url.searchParams.set(name, String(value));
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 15_000);
  let response: Response;
  try {
    response = await fetch(url, { method: input.method, headers: { Accept: "application/json", ...(input.body === undefined ? {} : { "Content-Type": "application/json" }), ...input.headers }, body: input.body === undefined ? undefined : JSON.stringify(input.body), signal: controller.signal });
  } catch (error) {
    clearTimeout(timer);
    const timedOut = error instanceof Error && error.name === "AbortError";
    await logCall(input, { outcome: timedOut ? "TIMEOUT" : "NETWORK_ERROR", durationMs: Date.now() - started });
    throw new ProviderUnavailableError(`${input.provider} ${timedOut ? "timed out" : "could not be reached"} (${input.operation}).`);
  }
  clearTimeout(timer);
  let json: Record<string, unknown> = {};
  try { const parsed = await response.json(); if (parsed && typeof parsed === "object") json = parsed as Record<string, unknown>; } catch { /* non-JSON body */ }
  const durationMs = Date.now() - started;
  const code = typeof json.code === "string" ? json.code : typeof json.response_code === "string" ? json.response_code : null;
  if (response.ok || options.acceptStatuses?.includes(response.status)) {
    await logCall(input, { httpStatus: response.status, outcome: response.ok ? "OK" : "ACCEPTED_ERROR", errorCode: response.ok ? null : code, durationMs });
    return { httpStatus: response.status, json };
  }
  if (response.status === 429) {
    const errors = json.errors as Record<string, unknown> | undefined;
    const header = Number(response.headers.get("retry-after"));
    const wait = typeof errors?.wait_seconds === "number" ? errors.wait_seconds : Number.isFinite(header) && header > 0 ? header : null;
    await logCall(input, { httpStatus: 429, outcome: "RATE_LIMITED", errorCode: code, durationMs });
    throw new ProviderRateLimitedError(`${input.provider} rate limit reached (${input.operation}).`, wait);
  }
  if (response.status >= 500) {
    await logCall(input, { httpStatus: response.status, outcome: "UNAVAILABLE", errorCode: code, durationMs });
    throw new ProviderUnavailableError(`${input.provider} returned ${response.status} (${input.operation}).`, response.status);
  }
  await logCall(input, { httpStatus: response.status, outcome: "REJECTED", errorCode: code, durationMs });
  const message = typeof json.message === "string" ? json.message.slice(0, 300) : `HTTP ${response.status}`;
  throw new ProviderRejectedError(`${input.provider} rejected ${input.operation}: ${message}`, response.status, code);
}

/** True for errors worth retrying later without changing the request. */
export function isRetryable(error: unknown) {
  return error instanceof ProviderUnavailableError || error instanceof ProviderRateLimitedError;
}

/** A JavaScript number for a provider that takes integer minor units; refuses unsafe values. */
export function minorToNumber(value: bigint) {
  if (value < BigInt(0) || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new ProviderRejectedError("Amount out of range for the provider.", 0, "amount_range");
  return Number(value);
}

/** Reads an integer minor-unit amount from provider JSON (number or numeric string). */
export function readMinor(value: unknown): bigint | null {
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^-?\d{1,18}$/.test(value)) return BigInt(value);
  return null;
}
