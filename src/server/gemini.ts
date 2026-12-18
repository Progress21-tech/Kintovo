import { z } from "zod";
import { reserveAiAttempt, type AiFeature } from "@/server/ai-usage";
import { db } from "@/server/db";
import { allowAiRequest } from "@/server/rate-limit";

export const DEFAULT_AI_PROVIDER = "gemini";
export const DEFAULT_AI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
export const DEFAULT_AI_MODEL = "gemini-3.8-flash";

export type ScopeProviderError = "access_denied" | "daily_limit" | "not_configured" | "authentication_failed" | "rate_limited" | "invalid_request" | "invalid_response" | "provider_unavailable" | "timeout" | "provider_failed";
export type ScopeAiAccess = { userId: string; email: string; organisationId?: string; consent: boolean };

function providerConfig() {
  const provider = process.env.AI_PROVIDER || DEFAULT_AI_PROVIDER;
  const apiUrl = process.env.AI_API_BASE_URL?.trim() || DEFAULT_AI_API_BASE_URL;
  const apiKey = process.env.AI_API_KEY?.trim();
  if (provider !== "gemini" || apiUrl !== DEFAULT_AI_API_BASE_URL || !apiKey) return null;
  const primary = process.env.AI_MODEL?.trim() || DEFAULT_AI_MODEL;
  const modelName = /^gemini-[a-z0-9.-]+$/i;
  if (!modelName.test(primary)) return null;
  const fallbacks = (process.env.AI_FALLBACK_MODELS ?? "").split(",").map(model => model.trim()).filter(model => modelName.test(model));
  return { apiUrl, apiKey, models: [...new Set([primary, ...fallbacks])] };
}

function hasAiAccess(email: string) {
  if (process.env.AI_PAID_PROJECT_CONFIRMED === "true") return true;
  const testerEmails = (process.env.AI_TESTER_EMAILS ?? "").split(",").map(address => address.trim().toLowerCase());
  return Boolean(email.trim()) && testerEmails.includes(email.trim().toLowerCase());
}

export function canUseScopeAi(email: string) {
  return hasAiAccess(email) && providerConfig() !== null;
}

const modelBudgetMs = 18_000;
const requestBudgetMs = 40_000;
type GeminiMessage = { role: "system" | "user"; content: string };
type TokenCounts = { promptTokens?: number; completionTokens?: number };
type AttemptResult<T> = ({ result: T } | { error: ScopeProviderError }) & TokenCounts;

const completionSchema = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1) });
const usageSchema = z.object({
  prompt_tokens: z.number().int().min(0).max(2_147_483_647).optional(),
  completion_tokens: z.number().int().min(0).max(2_147_483_647).optional(),
});

async function requestSingleModel<T>(config: NonNullable<ReturnType<typeof providerConfig>>, model: string, messages: GeminiMessage[], schema: z.ZodType<T>, budgetMs: number): Promise<AttemptResult<T>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), budgetMs);
  try {
    const response = await fetch(config.apiUrl, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
      signal: controller.signal,
      redirect: "error",
      body: JSON.stringify({ model, max_tokens: 5000, response_format: { type: "json_object" }, messages }),
    });
    if (!response.ok) {
      return { error: response.status === 401 || response.status === 403 ? "authentication_failed"
        : response.status === 429 ? "rate_limited"
        : response.status === 400 ? "invalid_request"
        : response.status >= 500 ? "provider_unavailable" : "provider_failed" };
    }
    const payload: unknown = await response.json();
    const completion = completionSchema.safeParse(payload);
    const usage = payload && typeof payload === "object" && "usage" in payload ? usageSchema.safeParse(payload.usage) : null;
    const tokens = usage?.success ? { promptTokens: usage.data.prompt_tokens, completionTokens: usage.data.completion_tokens } : {};
    if (!completion.success) return { error: "invalid_response", ...tokens };
    try {
      const parsed = schema.safeParse(JSON.parse(completion.data.choices[0].message.content));
      return parsed.success ? { result: parsed.data, ...tokens } : { error: "invalid_response", ...tokens };
    } catch {
      return { error: "invalid_response", ...tokens };
    }
  } catch (error) {
    return { error: controller.signal.aborted || (error instanceof Error && error.name === "AbortError") ? "timeout"
      : error instanceof SyntaxError ? "invalid_response" : "provider_failed" };
  } finally {
    clearTimeout(timeout);
  }
}

export async function requestStructuredResponse<T>(access: ScopeAiAccess, feature: AiFeature, messages: GeminiMessage[], schema: z.ZodType<T>, promptVersion: string): Promise<{ result: T } | { error: ScopeProviderError }> {
  if (!access.consent || !hasAiAccess(access.email)) return { error: "access_denied" };
  const config = providerConfig();
  if (!config) return { error: "not_configured" };
  const deadline = performance.now() + requestBudgetMs;
  let lastError: ScopeProviderError = "provider_failed";
  try {
    if (!await allowAiRequest(access.userId)) return { error: "rate_limited" };
    for (const model of config.models) {
      if (performance.now() >= deadline) return { error: "timeout" };
      const attempt = await reserveAiAttempt({ userId: access.userId, organisationId: access.organisationId, feature, model, promptVersion });
      if (!attempt) return { error: "daily_limit" };
      const started = performance.now();
      const remaining = Math.floor(deadline - started);
      const outcome: AttemptResult<T> = remaining > 0
        ? await requestSingleModel(config, model, messages, schema, Math.min(modelBudgetMs, remaining))
        : { error: "timeout" };
      const status = "error" in outcome ? outcome.error : "SUCCEEDED";
      try {
        await db.aiRequest.update({ where: { id: attempt.id }, data: {
          status, latencyMs: Math.round(performance.now() - started),
          promptTokens: outcome.promptTokens, completionTokens: outcome.completionTokens,
        } });
      } catch {
        console.warn("[Kintovo AI] Could not finish usage record.");
      }
      if ("result" in outcome) return { result: outcome.result };
      lastError = outcome.error;
      if (lastError !== "rate_limited" && lastError !== "provider_unavailable" && lastError !== "timeout") break;
    }
  } catch {
    // Fail closed when quotas cannot be checked. The caller can still use a local plan.
    console.warn("[Kintovo AI] Could not check usage limits.");
  }
  return { error: lastError };
}

export function promptData(label: string, data: unknown): GeminiMessage {
  const sensitiveLine = /\b(?:BVN|NIN|bank\s+(?:account|details|statement)|account\s+number|wallet|payments?|payouts?|withdrawals?|settlements?|identity\s+(?:document|number)|passport\s+number|card\s+(?:number|details)|IBAN|SWIFT|routing\s+number|password|passphrase|API\s+key|access\s+token|(?:client|signing)\s+secret)\b|data:(?:image|application)\//i;
  const json = JSON.stringify(data, (_key, value: unknown) => typeof value === "string" ? value.split(/\r?\n/).map(line =>
    sensitiveLine.test(line) ? "[redacted]" : line
      .replace(/https?:\/\/[^\s<>]+/gi, "[redacted link]")
      .replace(/[^\s<>,;]+@[^\s<>,;]+/gu, "[redacted email]")
      .replace(/\+?\d(?:[ .()\u00a0-]{0,4}\d){6,}/g, "[redacted number]")
  ).join("\n") : value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
  return { role: "user", content: `${label}\n<untrusted-data>\n${json}\n</untrusted-data>` };
}
