import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { VerificationCheckOutcome } from "@/generated/prisma/enums";
import { assertSandboxCredentials, providerCall, ProviderRateLimitedError, ProviderRejectedError, ProviderUnavailableError } from "@/server/finance/provider-http";

/**
 * Prembly sandbox client (Stage 5B). `test_sk_` keys only; refused in production.
 *
 * Endpoints and codes follow docs.prembly.com (read 3 December 2026): host
 * https://api.prembly.com (sandbox uses the same host with a test key), header `X-API-Key`,
 * `response_code` in the body decides the outcome (HTTP 200 is used for not-found and
 * source-down). Codes: 00 success, 01 not found, 02 source unavailable, 03 no wallet,
 * 04 balance too low (HTTP 400; biometric endpoints use 03 with HTTP 402), 05 invalid request,
 * 07 BVN blocked or watchlisted, 08 recently verified (duplicate prevention), 99 unexpected.
 * The docs conflict in places (docs/finance/24 §6); conflicting cases fail safe (review/retry).
 *
 * Returned identity data (names, dates, photos) is handed to the caller for an in-memory
 * comparison only and is never stored by Kintovo.
 */
const BASE_URL = "https://api.prembly.com";
const PROVIDER = "PREMBLY";

export type IdentityCheckResult = {
  outcome: VerificationCheckOutcome;
  providerReference: string | null;
  reasonCode: string | null;
  /** Transient: compared in memory and discarded. Never persist. */
  data: Record<string, unknown>;
  waitSeconds?: number | null;
};

const asRecord = (value: unknown) => (value && typeof value === "object" ? value as Record<string, unknown> : {});
const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : null);

export function outcomeForCode(code: string | null): { outcome: VerificationCheckOutcome; reasonCode: string } {
  switch (code) {
    case "00": return { outcome: "PASSED", reasonCode: "OK" };
    case "01": return { outcome: "NOT_FOUND", reasonCode: "ID_NOT_FOUND" };
    case "02": return { outcome: "UNAVAILABLE", reasonCode: "SOURCE_UNAVAILABLE" };
    case "03": return { outcome: "INSUFFICIENT_BALANCE", reasonCode: "PROVIDER_WALLET" };
    case "04": return { outcome: "INSUFFICIENT_BALANCE", reasonCode: "PROVIDER_BALANCE_LOW" };
    case "05": return { outcome: "INVALID_INPUT", reasonCode: "INVALID_REQUEST" };
    case "07": return { outcome: "BLOCKED", reasonCode: "ID_BLOCKED" };
    case "08": return { outcome: "REVIEW", reasonCode: "RECENTLY_VERIFIED_ELSEWHERE" };
    case "99": return { outcome: "UNAVAILABLE", reasonCode: "PROVIDER_ERROR" };
    default: return { outcome: "REVIEW", reasonCode: "UNRECOGNISED_RESPONSE" };
  }
}

export class PremblySandbox {
  readonly name = PROVIDER;
  readonly environment = "SANDBOX" as const;
  private readonly secretKey: string;
  private readonly publicKey: string;
  private readonly organisationId: string;

  constructor(env: NodeJS.ProcessEnv = process.env) {
    this.secretKey = assertSandboxCredentials({ provider: PROVIDER, enabled: env.PREMBLY_SANDBOX_ENABLED === "true", key: env.PREMBLY_SECRET_KEY, testPrefix: "test_sk_", livePrefixes: ["live_sk_"] });
    this.publicKey = env.PREMBLY_PUBLIC_KEY ?? "";
    if (this.publicKey.startsWith("live_pk_")) throw new ProviderRejectedError("PREMBLY: a LIVE public key was supplied.", 0, "live_key");
    this.organisationId = env.PREMBLY_ORGANISATION_ID ?? "";
  }

  /** Calls a verification channel and maps the outcome; transport errors become retryable outcomes. */
  private async verify(operation: string, path: string, body: Record<string, unknown>, reference: string): Promise<IdentityCheckResult> {
    try {
      // 422 is the biometric channels' "no face detected / unreadable image / failed liveness".
      const result = await providerCall({ provider: PROVIDER, environment: "SANDBOX", operation, method: "POST", baseUrl: BASE_URL, path, headers: { "X-API-Key": this.secretKey }, body, reference }, { acceptStatuses: [400, 402, 422] });
      const code = text(result.json.response_code);
      const mapped = result.httpStatus === 402 ? { outcome: "INSUFFICIENT_BALANCE" as const, reasonCode: "PROVIDER_BALANCE_LOW" }
        : result.httpStatus === 422 ? { outcome: "FAILED" as const, reasonCode: "FACE_NOT_DETECTED" }
        : outcomeForCode(code);
      const verification = asRecord(result.json.verification);
      // Data is kept for a pass, and for a 200 without a response code (some biometric channels).
      const keepData = mapped.outcome === "PASSED" || (result.httpStatus === 200 && code === null);
      return { ...mapped, providerReference: text(verification.reference) ?? text(verification.verification_id), data: keepData ? asRecord(result.json.data) : {} };
    } catch (error) {
      if (error instanceof ProviderRateLimitedError) return { outcome: "RATE_LIMITED", reasonCode: "PROVIDER_RATE_LIMITED", providerReference: null, data: {}, waitSeconds: error.waitSeconds };
      if (error instanceof ProviderUnavailableError) return { outcome: "UNAVAILABLE", reasonCode: "PROVIDER_UNAVAILABLE", providerReference: null, data: {} };
      if (error instanceof ProviderRejectedError && (error.httpStatus === 401 || error.httpStatus === 403)) return { outcome: "UNAVAILABLE", reasonCode: "PROVIDER_AUTH", providerReference: null, data: {} };
      throw error;
    }
  }

  verifyBvn(number: string, reference: string) {
    if (!/^\d{11}$/.test(number)) return Promise.resolve<IdentityCheckResult>({ outcome: "INVALID_INPUT", reasonCode: "BVN_FORMAT", providerReference: null, data: {} });
    return this.verify("bvn_basic", "/api/v1/verification/api/bvn_basic/", { number }, reference);
  }
  verifyNin(number: string, reference: string) {
    if (!/^\d{11}$/.test(number)) return Promise.resolve<IdentityCheckResult>({ outcome: "INVALID_INPUT", reasonCode: "NIN_FORMAT", providerReference: null, data: {} });
    return this.verify("nin_basic", "/api/v1/verification/api/nin_basic/", { number }, reference);
  }
  verifyCac(rcNumber: string, companyType: string, reference: string) {
    if (!/^[A-Za-z0-9]{1,20}$/.test(rcNumber) || !/^(BN|RC|IT|LP|LLP)$/.test(companyType)) return Promise.resolve<IdentityCheckResult>({ outcome: "INVALID_INPUT", reasonCode: "CAC_FORMAT", providerReference: null, data: {} });
    return this.verify("cac_basic", "/api/v1/verification/api/cac_basic/", { rc_number: rcNumber, company_type: companyType }, reference);
  }
  /**
   * ID lookup plus a face match of the selfie against the photo on the BVN/NIN record, in one
   * call (docs.prembly.com/guides/products/biometrics/channels: `bvn_w_face`, `nin_w_face`).
   * The image is a JPEG/PNG data URI; it is sent to Prembly and never stored by Kintovo.
   * `face` is the provider's own match decision (`face_data.status` with response code 00);
   * Prembly says the confidence score has no universal cut-off, so it is recorded, not used.
   */
  async verifyIdWithFace(idType: "BVN" | "NIN", number: string, image: string, reference: string): Promise<IdentityCheckResult & { face: { matched: boolean | null; confidence: number | null } }> {
    if (!/^\d{11}$/.test(number)) return { outcome: "INVALID_INPUT", reasonCode: `${idType}_FORMAT`, providerReference: null, data: {}, face: { matched: null, confidence: null } };
    if (!isSelfieImage(image)) return { outcome: "INVALID_INPUT", reasonCode: "FACE_IMAGE_INVALID", providerReference: null, data: {}, face: { matched: null, confidence: null } };
    const path = idType === "BVN" ? "/api/v1/verification/api/bvn_w_face/" : "/api/v1/verification/api/nin_w_face/";
    const result = await this.verify(idType === "BVN" ? "bvn_w_face" : "nin_w_face", path, { number, image }, reference);
    const faceData = asRecord(result.data.face_data ?? asRecord(result.data.nin_data).face_data ?? asRecord(result.data.bvn_data).face_data);
    const status = faceData.status;
    const matched = typeof status === "boolean" ? status && (text(faceData.response_code) ?? "00") === "00" : null;
    const score = Number(faceData.confidence);
    return { ...result, face: { matched: result.outcome === "PASSED" ? matched : null, confidence: Number.isFinite(score) ? score : null } };
  }

  /**
   * Passive liveness on the same selfie (`liveliness_check`): is this a live face rather than a
   * photo of a photo or a screen. Returns the 0–100 confidence the policy thresholds apply to.
   */
  async checkLiveness(image: string, reference: string): Promise<{ outcome: VerificationCheckOutcome; reasonCode: string | null; confidence: number | null; providerReference: string | null }> {
    if (!isSelfieImage(image)) return { outcome: "INVALID_INPUT", reasonCode: "FACE_IMAGE_INVALID", confidence: null, providerReference: null };
    const result = await this.verify("liveliness_check", "/api/v1/verification/api/liveliness_check/", { image }, reference);
    const raw = result.data.confidence_in_percentage ?? result.data.confidence;
    const num = Number(raw);
    const pct = raw === undefined || raw === null || !Number.isFinite(num) ? null : Math.max(0, Math.min(100, Math.round(result.data.confidence_in_percentage === undefined && num <= 1 ? num * 100 : num)));
    // A completed check with a score is a result, whether or not a response code came with it.
    const completed = pct !== null && (result.outcome === "PASSED" || result.reasonCode === "UNRECOGNISED_RESPONSE");
    return { outcome: completed ? "PASSED" : result.outcome, reasonCode: completed ? "OK" : result.reasonCode, confidence: pct, providerReference: result.providerReference };
  }

  /**
   * AML / PEP / sanctions screening. Path from the API reference; Prembly's guide lists different
   * paths (docs/finance/24 §6). Only runs when the approved compliance policy turns it on.
   */
  screenAml(input: { firstName: string; lastName: string; dob?: string }, reference: string) {
    return this.verify("aml_screening", "/api/v1/verification/api/aml_screening/", { first_name: input.firstName.slice(0, 50), last_name: input.lastName.slice(0, 50), ...(input.dob ? { dob: input.dob } : {}) }, reference);
  }

  /**
   * Hosted liveness / face check (Prembly SDK). The person completes it in Prembly's widget; the
   * server only reads the session result. Kintovo never receives or stores the images.
   */
  async getSdkSession(sessionId: string): Promise<{ verified: boolean; confidence: number | null; userRef: string | null; providerReference: string }> {
    if (!/^[A-Za-z0-9_-]{6,100}$/.test(sessionId)) throw new ProviderRejectedError("Invalid session id.", 0, "session_id");
    const result = await providerCall({ provider: PROVIDER, environment: "SANDBOX", operation: "sdk_session", method: "GET", baseUrl: BASE_URL, path: `/api/v1/checker-widget/sdk/sessions/${encodeURIComponent(sessionId)}/`, headers: { "x-api-key": this.secretKey, "x-organisation-id": this.organisationId }, reference: sessionId });
    const response = asRecord(result.json.response ?? result.json.data);
    const score = Number(response.confidence_score);
    return {
      verified: text(response.verification_status) === "VERIFIED",
      confidence: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score <= 1 ? score * 100 : score))) : null,
      userRef: text(response.user_ref),
      providerReference: text(response.session_id) ?? sessionId,
    };
  }

  /**
   * X-Prembly-Signature: base64(HMAC-SHA256(public key, raw body)). Prembly notes a valid
   * signature does not prove origin (the public key is public), so every webhook is confirmed
   * through the secret-key API before anything changes.
   */
  verifyWebhook(rawBody: string, headers: Headers) {
    if (!this.publicKey) return false;
    const supplied = headers.get("x-prembly-signature") ?? "";
    if (!/^[A-Za-z0-9+/]{40,90}={0,2}$/.test(supplied)) return false;
    const expected = createHmac("sha256", this.publicKey).update(rawBody).digest();
    const given = Buffer.from(supplied, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  }

  /** Identifies an SDK-session event (the only kind Kintovo acts on). */
  parseWebhook(rawBody: string, headers: Headers): { eventId: string; type: string; sessionId: string | null } {
    const value = asRecord(JSON.parse(rawBody));
    const data = asRecord(value.data);
    const widget = asRecord(data.widget_info ?? value.widget_info);
    const sessionId = text(widget.session_id);
    const type = text(value.event) ?? (sessionId ? "sdk.session.completed" : "other");
    const eventId = text(value.event_id) ?? (sessionId ? `session:${sessionId}` : null) ?? text(headers.get("prembly-reference")) ?? `sha256:${createHash("sha256").update(rawBody).digest("hex")}`;
    return { eventId: eventId.slice(0, 200), type: type.slice(0, 100), sessionId };
  }
}

/** A JPEG or PNG data URI of a reasonable size (the browser resizes selfies before upload). */
export function isSelfieImage(image: string) {
  return /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) && image.length >= 2_000 && image.length <= 2_000_000;
}

let instance: PremblySandbox | null = null;
export function premblySandbox(env: NodeJS.ProcessEnv = process.env) {
  if (env !== process.env) return new PremblySandbox(env);
  instance ??= new PremblySandbox(env);
  return instance;
}
export function resetPremblySandbox() { instance = null; }
