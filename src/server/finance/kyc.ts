import { createHash, createHmac } from "node:crypto";
import { db } from "@/server/db";
import type { FinancialVerification, Prisma } from "@/generated/prisma/client";
import type { FinancialVerificationStatus, VerificationCheckOutcome, VerificationCheckType } from "@/generated/prisma/enums";
import { effectiveStatus } from "@/server/finance/verification";
import { companyNamesMatch, namesMatch, nameTokens } from "@/server/finance/names";
import { isSelfieImage, premblySandbox, type IdentityCheckResult } from "@/server/finance/prembly";
import { isRetryable, ProviderConfigError } from "@/server/finance/provider-http";

/**
 * KYC/KYB orchestration (Stage 5B, Prembly sandbox) on the Stage 5A FinancialVerification model.
 *
 * - Financial verification is needed only for financial actions (Stage 5A permission table), never
 *   to register or browse.
 * - Data minimisation: the identity number is sent to the provider once and never stored; a
 *   keyed HMAC of it detects repeated requests. Names and other data returned by the provider are
 *   compared in memory and discarded. The selfie (submitIdentityWithSelfie) passes through
 *   Kintovo's server to Prembly and is never stored or logged. Stored: provider reference, check type, outcome, reason code, risk
 *   level or confidence, dates, and the verification level (e.g. "ID+LIVENESS").
 * - A provider's "verified" is evidence, not a legal conclusion: the policy (which checks are
 *   needed) is configuration awaiting the approved compliance policy (docs/finance/24).
 * - Sandbox results are marked SANDBOX and never grant permissions in production (verification.ts).
 */
type Tx = Prisma.TransactionClient;
export const KYC_POLICY_SETTING = "kyc_policy";

export type KycPolicy = { requireLiveness: boolean; requireFaceMatch: boolean; livenessAccept: number; livenessReview: number; requireAml: boolean; validityDays: number | null; maxIdAttempts: number };
/**
 * Defaults until a compliance policy is approved: ID + liveness + a face match against the ID
 * photo; AML off; no expiry; 3 ID attempts. Liveness alone only proves a live person, not that
 * the person is the ID's holder (audit H4). The selfie flow gets the face match from Prembly
 * (`bvn_w_face` / `nin_w_face`); only the older two-step flow still ends in an admin face-match
 * review (FACE_MATCH_REQUIRED).
 */
export const DEFAULT_KYC_POLICY: KycPolicy = { requireLiveness: true, requireFaceMatch: true, livenessAccept: 90, livenessReview: 70, requireAml: false, validityDays: null, maxIdAttempts: 3 };

export async function kycPolicy(client: Tx | typeof db = db): Promise<KycPolicy> {
  const row = await client.platformSetting.findUnique({ where: { key: KYC_POLICY_SETTING } });
  const v = (row?.value ?? {}) as Record<string, unknown>;
  const int = (x: unknown, lo: number, hi: number) => (typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi ? x : null);
  return {
    requireLiveness: typeof v.requireLiveness === "boolean" ? v.requireLiveness : DEFAULT_KYC_POLICY.requireLiveness,
    requireFaceMatch: typeof v.requireFaceMatch === "boolean" ? v.requireFaceMatch : DEFAULT_KYC_POLICY.requireFaceMatch,
    livenessAccept: int(v.livenessAccept, 50, 100) ?? DEFAULT_KYC_POLICY.livenessAccept,
    livenessReview: int(v.livenessReview, 0, 100) ?? DEFAULT_KYC_POLICY.livenessReview,
    requireAml: typeof v.requireAml === "boolean" ? v.requireAml : DEFAULT_KYC_POLICY.requireAml,
    validityDays: int(v.validityDays, 30, 3650) ?? DEFAULT_KYC_POLICY.validityDays,
    maxIdAttempts: int(v.maxIdAttempts, 1, 10) ?? DEFAULT_KYC_POLICY.maxIdAttempts,
  };
}

export class KycError extends Error {
  constructor(message: string) { super(message); this.name = "KycError"; }
}

const RETRYABLE: VerificationCheckOutcome[] = ["UNAVAILABLE", "RATE_LIMITED", "INSUFFICIENT_BALANCE", "PENDING"];
const UNDER_REVIEW: FinancialVerificationStatus[] = ["REQUIRES_REVIEW", "RESTRICTED", "REJECTED"];

function keySecret(env: NodeJS.ProcessEnv) {
  const secret = env.KYC_REQUEST_KEY_SECRET || env.AUTH_SECRET;
  if (!secret || secret.length < 16) throw new ProviderConfigError("KYC_REQUEST_KEY_SECRET (or AUTH_SECRET) must be set to at least 16 characters.");
  return secret;
}

/** Keyed hash of a check's input: detects a repeated request without storing the input. */
export function requestKey(verificationId: string, type: VerificationCheckType, input: string, env: NodeJS.ProcessEnv = process.env) {
  return createHmac("sha256", keySecret(env)).update(`${verificationId}:${type}:${input}`).digest("hex");
}

/** Keyed hash of an ID (type + number) WITHOUT the verification: finds one ID used by several accounts (audit H4). */
export function identityKey(idType: "BVN" | "NIN", idNumber: string, env: NodeJS.ProcessEnv = process.env) {
  return createHmac("sha256", keySecret(env)).update(`identity:${idType}:${idNumber.trim()}`).digest("hex");
}

/** Bind company destinations to the CAC result, including digits and the full legal name. */
export function registeredNameHash(name: string) {
  const canonical = name.normalize("NFKC").toLowerCase().replace(/\bltd\.?$/u, "limited")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (!canonical) throw new KycError("A registered company name is required.");
  return createHmac("sha256", keySecret(process.env)).update(`company:${canonical}`).digest("hex");
}

/** Keyed hashes of the words of a name (order-free): lets later checks compare with the verified name without storing it. */
export function nameTokenHashes(name: string, env: NodeJS.ProcessEnv = process.env) {
  const secret = keySecret(env);
  return [...new Set(nameTokens(name))].map((token) => createHmac("sha256", secret).update(`name:${token}`).digest("hex").slice(0, 32));
}

/** namesMatch against the verified name's hashed words (same rule: two shared words, or the only word). */
export function matchesVerifiedName(verifiedHashes: string[], candidate: string, env: NodeJS.ProcessEnv = process.env) {
  if (verifiedHashes.length === 0) return false;
  const have = new Set(nameTokenHashes(candidate, env));
  const hits = verifiedHashes.filter((hash) => have.has(hash)).length;
  return verifiedHashes.length === 1 ? hits === 1 : hits >= 2;
}

/** Full name from whichever name fields a provider returned (kept in memory only). */
function returnedName(data: Record<string, unknown>) {
  const pick = (...keys: string[]) => keys.map((k) => data[k]).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  return [pick("firstName", "first_name", "firstname"), pick("middleName", "middle_name", "middlename"), pick("lastName", "last_name", "lastname", "surname")].filter(Boolean).join(" ");
}

async function recordCheck(tx: Tx, verificationId: string, input: { type: VerificationCheckType; key: string | null; result: Pick<IdentityCheckResult, "outcome" | "providerReference" | "reasonCode">; riskLevel?: string | null; confidence?: number | null; reviewedById?: string | null; note?: string | null; provider?: string; identityKey?: string | null }) {
  const data = { verificationId, checkType: input.type, identityKey: input.identityKey ?? null, provider: input.provider ?? "PREMBLY", environment: input.provider === "KINTOVO" ? null : ("SANDBOX" as const), requestKey: input.key, providerReference: input.result.providerReference, outcome: input.result.outcome, reasonCode: input.result.reasonCode, riskLevel: input.riskLevel ?? null, confidence: input.confidence ?? null, reviewedById: input.reviewedById ?? null, note: input.note?.slice(0, 500) ?? null };
  if (input.key) return tx.financialVerificationCheck.upsert({ where: { requestKey: input.key }, update: data, create: data });
  return tx.financialVerificationCheck.create({ data });
}

async function setStatus(tx: Tx, v: FinancialVerification, patch: Prisma.FinancialVerificationUpdateInput, audit: { action: string; actorId?: string | null; metadata?: Record<string, unknown> }) {
  const updated = await tx.financialVerification.update({ where: { id: v.id }, data: patch });
  await tx.auditLog.create({ data: { actorId: audit.actorId ?? null, action: audit.action, entityType: "FinancialVerification", entityId: v.id, metadata: { from: v.status, to: updated.status, reasonCode: updated.reasonCode, environment: updated.environment, ...audit.metadata } as Prisma.InputJsonValue } });
  return updated;
}

/** Moves an individual verification to VERIFIED once every check the policy needs has passed. */
async function finaliseIndividual(tx: Tx, verificationId: string, policy: KycPolicy, now: Date) {
  const v = await tx.financialVerification.findUniqueOrThrow({ where: { id: verificationId } });
  if (UNDER_REVIEW.includes(v.status)) return v;
  const passed = new Set((await tx.financialVerificationCheck.findMany({ where: { verificationId, outcome: "PASSED" }, select: { checkType: true } })).map((c) => c.checkType));
  const idPassed = passed.has("BVN") || passed.has("NIN");
  if (!idPassed) return v;
  if (policy.requireLiveness && !passed.has("FACE_LIVENESS")) return setStatus(tx, v, { status: "PENDING", level: "ID", reasonCode: "LIVENESS_REQUIRED" }, { action: "KYC_STEP_COMPLETED" });
  if (policy.requireAml && !passed.has("AML_SCREENING")) return setStatus(tx, v, { status: "PENDING", level: policy.requireLiveness ? "ID+LIVENESS" : "ID", reasonCode: "AML_REQUIRED" }, { action: "KYC_STEP_COMPLETED" });
  const level = ["ID", policy.requireLiveness ? "LIVENESS" : null, policy.requireAml ? "AML" : null].filter(Boolean).join("+");
  // Audit H4: until a provider face match against the ID photo exists, an admin confirms that
  // the person is the ID's holder before VERIFIED.
  if (policy.requireFaceMatch && !passed.has("FACE_MATCH")) return setStatus(tx, v, { status: "REQUIRES_REVIEW", level, reasonCode: "FACE_MATCH_REQUIRED" }, { action: "KYC_SENT_TO_REVIEW" });
  const expiresAt = policy.validityDays ? new Date(now.getTime() + policy.validityDays * 86_400_000) : null;
  return setStatus(tx, v, { status: "VERIFIED", level, reasonCode: null, verifiedAt: now, expiresAt }, { action: "KYC_VERIFIED", metadata: { level } });
}

async function individualVerification(userId: string) {
  return db.financialVerification.upsert({ where: { userId_kind: { userId, kind: "INDIVIDUAL_KYC" } }, update: {}, create: { userId, kind: "INDIVIDUAL_KYC", status: "NOT_STARTED" } });
}

export type KycOutcome = { status: FinancialVerificationStatus; reasonCode: string | null; duplicate?: boolean };

/** Step 1 for a professional or business member: BVN or NIN lookup with a name comparison. */
export async function submitIndividualIdentity(userId: string, input: { idType: "BVN" | "NIN"; idNumber: string }, now = new Date()): Promise<KycOutcome> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
  const v = await individualVerification(userId);
  const current = effectiveStatus(v, now);
  if (current === "VERIFIED") return { status: "VERIFIED", reasonCode: null };
  if (UNDER_REVIEW.includes(current)) throw new KycError("Your verification is with our review team. We'll let you know the outcome.");
  const key = requestKey(v.id, input.idType, input.idNumber.trim());
  const previous = await db.financialVerificationCheck.findUnique({ where: { requestKey: key } });
  if (previous && !RETRYABLE.includes(previous.outcome)) return { status: v.status, reasonCode: v.reasonCode, duplicate: true };
  const policy = await kycPolicy();
  const idKey = identityKey(input.idType, input.idNumber);
  // Audit H4: one ID, one account. An ID already accepted (or under review) for another account
  // goes to review without a new (billed) provider call.
  const usedElsewhere = await db.financialVerificationCheck.findFirst({ where: { identityKey: idKey, outcome: { in: ["PASSED", "REVIEW"] }, verificationId: { not: v.id } }, select: { id: true } });
  let result: IdentityCheckResult;
  let verifiedNameTokens: string[] | null = null;
  if (usedElsewhere) {
    result = { outcome: "REVIEW", reasonCode: "ID_ALREADY_USED", providerReference: null, data: {} };
  } else {
    await db.financialVerification.update({ where: { id: v.id }, data: { status: "PENDING", provider: "PREMBLY", environment: "SANDBOX", reasonCode: "CHECK_IN_PROGRESS" } });
    const client = premblySandbox();
    result = input.idType === "BVN" ? await client.verifyBvn(input.idNumber.trim(), v.id) : await client.verifyNin(input.idNumber.trim(), v.id);
    if (result.outcome === "PASSED") {
      const name = returnedName(result.data);
      // The ID's official name, kept only as keyed word hashes (audit H4): later checks compare
      // with it instead of the editable profile name.
      if (name) verifiedNameTokens = nameTokenHashes(name);
      if (!name) result = { ...result, outcome: "REVIEW", reasonCode: "NO_NAME_RETURNED" };
      else if (!namesMatch(user.name, name)) result = { ...result, outcome: "REVIEW", reasonCode: "NAME_MISMATCH" };
    }
  }
  result = { ...result, data: {} }; // discard returned identity data
  return db.$transaction(async (tx) => {
    await recordCheck(tx, v.id, { type: input.idType, key, result, identityKey: idKey });
    if (verifiedNameTokens) await tx.financialVerification.update({ where: { id: v.id }, data: { verifiedNameTokens } });
    const fresh = await tx.financialVerification.findUniqueOrThrow({ where: { id: v.id } });
    return applyIdOutcome(tx, fresh, result, policy, now);
  });
}

/** What an ID-check result does to the verification (shared by the basic and selfie flows). */
async function applyIdOutcome(tx: Tx, fresh: FinancialVerification, result: Pick<IdentityCheckResult, "outcome" | "reasonCode" | "waitSeconds">, policy: KycPolicy, now: Date): Promise<KycOutcome> {
    switch (result.outcome) {
      case "PASSED": {
        const done = await finaliseIndividual(tx, fresh.id, policy, now);
        return { status: done.status, reasonCode: done.reasonCode };
      }
      case "NOT_FOUND":
      case "INVALID_INPUT": {
        const attempts = fresh.attempts + 1;
        const tooMany = attempts >= policy.maxIdAttempts;
        const s = await setStatus(tx, fresh, { attempts, status: tooMany ? "REQUIRES_REVIEW" : "NOT_STARTED", reasonCode: tooMany ? "TOO_MANY_ATTEMPTS" : result.reasonCode }, { action: tooMany ? "KYC_SENT_TO_REVIEW" : "KYC_ID_NOT_CONFIRMED" });
        return { status: s.status, reasonCode: s.reasonCode };
      }
      case "BLOCKED": {
        const s = await setStatus(tx, fresh, { status: "RESTRICTED", reasonCode: "ID_BLOCKED" }, { action: "KYC_RESTRICTED" });
        return { status: s.status, reasonCode: s.reasonCode };
      }
      case "REVIEW": {
        const s = await setStatus(tx, fresh, { status: "REQUIRES_REVIEW", reasonCode: result.reasonCode }, { action: "KYC_SENT_TO_REVIEW" });
        return { status: s.status, reasonCode: s.reasonCode };
      }
      default: {
        // Provider unavailable, rate limited or out of balance: nothing is decided; the person
        // can try again later. A low balance is an operations alert.
        const s = await setStatus(tx, fresh, { status: "PENDING", reasonCode: result.reasonCode }, { action: result.outcome === "INSUFFICIENT_BALANCE" ? "KYC_PROVIDER_BALANCE_LOW" : "KYC_PROVIDER_UNAVAILABLE", metadata: { waitSeconds: result.waitSeconds ?? null } });
        return { status: s.status, reasonCode: s.reasonCode };
      }
    }
}

/**
 * One-step identity check with a selfie (founder decision, 7 December 2026): the ID lookup, a face
 * match of the selfie against the photo on the BVN/NIN record, and a passive liveness check on the
 * same selfie, all through Prembly. Replaces the hosted-widget step and the admin face-match
 * review when everything passes. The selfie is sent to Prembly only; Kintovo never stores it
 * (only the outcomes and scores).
 * - Face not matched, no face found, or liveness failed: the person can try again (counts toward
 *   the attempt limit, then review).
 * - Liveness in the review band, or a face result the provider didn't give: review.
 * - Provider unavailable: nothing is decided; trying again is allowed (no request key is kept).
 */
export async function submitIdentityWithSelfie(userId: string, input: { idType: "BVN" | "NIN"; idNumber: string; image: string }, now = new Date()): Promise<KycOutcome> {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
  const v = await individualVerification(userId);
  const current = effectiveStatus(v, now);
  if (current === "VERIFIED") return { status: "VERIFIED", reasonCode: null };
  if (UNDER_REVIEW.includes(current)) throw new KycError("Your verification is with our review team. We'll let you know the outcome.");
  const idNumber = input.idNumber.trim();
  if (!isSelfieImage(input.image)) throw new KycError("Take a clear photo of your face, then try again.");
  const imageHash = createHash("sha256").update(input.image).digest("hex");
  const key = requestKey(v.id, input.idType, `${idNumber}:${imageHash}`);
  const previous = await db.financialVerificationCheck.findUnique({ where: { requestKey: key } });
  if (previous && !RETRYABLE.includes(previous.outcome)) return { status: v.status, reasonCode: v.reasonCode, duplicate: true };
  const policy = await kycPolicy();
  const idKey = identityKey(input.idType, idNumber);
  const usedElsewhere = await db.financialVerificationCheck.findFirst({ where: { identityKey: idKey, outcome: { in: ["PASSED", "REVIEW"] }, verificationId: { not: v.id } }, select: { id: true } });

  let id: IdentityCheckResult = { outcome: "REVIEW", reasonCode: "ID_ALREADY_USED", providerReference: null, data: {} };
  let face: { outcome: VerificationCheckOutcome; reasonCode: string; confidence: number | null } | null = null;
  let live: { outcome: VerificationCheckOutcome; reasonCode: string | null; confidence: number | null; providerReference: string | null } | null = null;
  let verifiedNameTokens: string[] | null = null;
  if (!usedElsewhere) {
    await db.financialVerification.update({ where: { id: v.id }, data: { status: "PENDING", provider: "PREMBLY", environment: "SANDBOX", reasonCode: "CHECK_IN_PROGRESS" } });
    const client = premblySandbox();
    const withFace = await client.verifyIdWithFace(input.idType, idNumber, input.image, v.id);
    id = withFace;
    if (withFace.outcome === "PASSED") {
      const name = returnedName(withFace.data) || returnedName(asObject(withFace.data.nin_data)) || returnedName(asObject(withFace.data.bvn_data));
      if (name) verifiedNameTokens = nameTokenHashes(name);
      if (!name) id = { ...id, outcome: "REVIEW", reasonCode: "NO_NAME_RETURNED" };
      else if (!namesMatch(user.name, name)) id = { ...id, outcome: "REVIEW", reasonCode: "NAME_MISMATCH" };
      face = withFace.face.matched === true ? { outcome: "PASSED", reasonCode: "OK", confidence: withFace.face.confidence }
        : withFace.face.matched === false ? { outcome: "FAILED", reasonCode: "FACE_NOT_MATCHED", confidence: withFace.face.confidence }
        : { outcome: "REVIEW", reasonCode: "FACE_RESULT_UNCLEAR", confidence: withFace.face.confidence };
      if (policy.requireLiveness && face.outcome !== "FAILED") {
        const l = await client.checkLiveness(input.image, v.id);
        live = l.outcome !== "PASSED" ? l
          : { ...l, outcome: l.confidence === null ? "REVIEW" : l.confidence >= policy.livenessAccept ? "PASSED" : l.confidence >= policy.livenessReview ? "REVIEW" : "FAILED", reasonCode: l.confidence === null ? "LIVENESS_BORDERLINE" : l.confidence >= policy.livenessAccept ? "OK" : l.confidence >= policy.livenessReview ? "LIVENESS_BORDERLINE" : "LIVENESS_FAILED" };
      }
    } else if (withFace.outcome === "FAILED") {
      // The provider refused the image itself (no face found, unreadable): the ID number was not
      // checked, so this is recorded as an unusable attempt and the person retakes the photo.
      id = { ...id, outcome: "INVALID_INPUT", reasonCode: "FACE_NOT_DETECTED" };
    }
  }
  const unavailable = [id.outcome, live?.outcome].some((o) => o && RETRYABLE.includes(o));
  const checkKey = (type: VerificationCheckType) => unavailable ? null : requestKey(v.id, type, `${idNumber}:${imageHash}`);
  return db.$transaction(async (tx) => {
    await recordCheck(tx, v.id, { type: input.idType, key: checkKey(input.idType), result: { outcome: id.outcome, providerReference: id.providerReference, reasonCode: id.reasonCode }, identityKey: idKey });
    if (face) await recordCheck(tx, v.id, { type: "FACE_MATCH", key: checkKey("FACE_MATCH"), result: { outcome: face.outcome, providerReference: id.providerReference, reasonCode: face.reasonCode }, confidence: face.confidence === null ? null : Math.round(face.confidence <= 1 ? face.confidence * 100 : face.confidence) });
    if (live) await recordCheck(tx, v.id, { type: "FACE_LIVENESS", key: checkKey("FACE_LIVENESS"), result: { outcome: live.outcome, providerReference: live.providerReference, reasonCode: live.reasonCode }, confidence: live.confidence });
    if (verifiedNameTokens) await tx.financialVerification.update({ where: { id: v.id }, data: { verifiedNameTokens } });
    const fresh = await tx.financialVerification.findUniqueOrThrow({ where: { id: v.id } });
    if (id.outcome !== "PASSED") return applyIdOutcome(tx, fresh, id, policy, now);
    // ID confirmed: the selfie decides between verified, try again and review.
    const retry = [face, live].find((c) => c?.outcome === "FAILED");
    if (retry) {
      const attempts = fresh.attempts + 1;
      const tooMany = attempts >= policy.maxIdAttempts;
      const s = await setStatus(tx, fresh, { attempts, status: tooMany ? "REQUIRES_REVIEW" : "NOT_STARTED", reasonCode: tooMany ? "TOO_MANY_ATTEMPTS" : retry.reasonCode }, { action: tooMany ? "KYC_SENT_TO_REVIEW" : "KYC_FACE_CHECK_FAILED" });
      return { status: s.status, reasonCode: s.reasonCode };
    }
    const unsure = [face, live].find((c) => c?.outcome === "REVIEW");
    if (unsure) {
      const s = await setStatus(tx, fresh, { status: "REQUIRES_REVIEW", reasonCode: unsure.reasonCode }, { action: "KYC_SENT_TO_REVIEW" });
      return { status: s.status, reasonCode: s.reasonCode };
    }
    if (live && live.outcome !== "PASSED") return applyIdOutcome(tx, fresh, { outcome: live.outcome, reasonCode: live.reasonCode }, policy, now);
    const done = await finaliseIndividual(tx, v.id, policy, now);
    return { status: done.status, reasonCode: done.reasonCode };
  });
}

const asObject = (value: unknown) => (value && typeof value === "object" ? value as Record<string, unknown> : {});

/**
 * Step 2: the hosted liveness check. The browser launches Prembly's widget with
 * user_ref = the verification id; afterwards the session result is read with the secret key.
 * `expectedVerificationId` (from the signed-in user) stops anyone submitting another person's session.
 */
export async function applyLivenessSession(sessionId: string, expectedVerificationId?: string, now = new Date()): Promise<KycOutcome & { outcome: VerificationCheckOutcome }> {
  let session;
  try {
    session = await premblySandbox().getSdkSession(sessionId);
  } catch (error) {
    if (isRetryable(error)) return { status: "PENDING", reasonCode: "PROVIDER_UNAVAILABLE", outcome: "UNAVAILABLE" };
    throw error;
  }
  const verificationId = session.userRef ?? "";
  if (!verificationId || (expectedVerificationId && verificationId !== expectedVerificationId)) {
    if (expectedVerificationId) await db.auditLog.create({ data: { action: "KYC_LIVENESS_SESSION_MISMATCH", entityType: "FinancialVerification", entityId: expectedVerificationId, metadata: { sessionOwnerMatches: false } } });
    throw new KycError("This liveness session does not belong to your verification.");
  }
  const policy = await kycPolicy();
  const outcome: VerificationCheckOutcome = !session.verified ? "FAILED" : session.confidence === null ? "REVIEW" : session.confidence >= policy.livenessAccept ? "PASSED" : session.confidence >= policy.livenessReview ? "REVIEW" : "FAILED";
  const key = requestKey(verificationId, "FACE_LIVENESS", sessionId);
  return db.$transaction(async (tx) => {
    const v = await tx.financialVerification.findUniqueOrThrow({ where: { id: verificationId } });
    await recordCheck(tx, v.id, { type: "FACE_LIVENESS", key, result: { outcome, providerReference: session.providerReference, reasonCode: outcome === "PASSED" ? "OK" : outcome === "REVIEW" ? "LIVENESS_BORDERLINE" : "LIVENESS_FAILED" }, confidence: session.confidence });
    if (UNDER_REVIEW.includes(v.status)) return { status: v.status, reasonCode: v.reasonCode, outcome };
    if (outcome === "REVIEW") { const s = await setStatus(tx, v, { status: "REQUIRES_REVIEW", reasonCode: "LIVENESS_BORDERLINE" }, { action: "KYC_SENT_TO_REVIEW" }); return { status: s.status, reasonCode: s.reasonCode, outcome }; }
    if (outcome === "FAILED") { const s = await setStatus(tx, v, { status: "PENDING", reasonCode: "LIVENESS_FAILED" }, { action: "KYC_LIVENESS_FAILED" }); return { status: s.status, reasonCode: s.reasonCode, outcome }; }
    const done = await finaliseIndividual(tx, v.id, policy, now);
    return { status: done.status, reasonCode: done.reasonCode, outcome };
  });
}

/** Step 3 (only when the approved policy requires it): AML / PEP / sanctions screening. */
export async function runAmlScreening(userId: string, input: { dob?: string } = {}, now = new Date()): Promise<KycOutcome> {
  const policy = await kycPolicy();
  if (!policy.requireAml) throw new KycError("AML screening is not switched on by the compliance policy.");
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } });
  const v = await individualVerification(userId);
  const parts = user.name.trim().split(/\s+/);
  const result = await premblySandbox().screenAml({ firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") || parts[0] || "", dob: input.dob }, v.id);
  const rule = (result.data.rule_evaluation ?? {}) as Record<string, unknown>;
  const hit = result.data.is_pep === true || result.data.is_sanctioned === true || result.data.is_fatf === true || rule.requires_manual_review === true;
  const outcome: VerificationCheckOutcome = result.outcome === "PASSED" ? (hit ? "REVIEW" : "PASSED") : result.outcome;
  const riskLevel = typeof rule.risk_level === "string" ? rule.risk_level.slice(0, 20) : null;
  return db.$transaction(async (tx) => {
    await recordCheck(tx, v.id, { type: "AML_SCREENING", key: null, result: { outcome, providerReference: result.providerReference, reasonCode: hit ? "SCREENING_MATCH" : result.reasonCode }, riskLevel });
    if (outcome === "REVIEW") { const s = await setStatus(tx, v, { status: "REQUIRES_REVIEW", reasonCode: "SCREENING_MATCH" }, { action: "KYC_SENT_TO_REVIEW", metadata: { riskLevel } }); return { status: s.status, reasonCode: s.reasonCode }; }
    if (outcome !== "PASSED") return { status: v.status, reasonCode: result.reasonCode };
    const done = await finaliseIndividual(tx, v.id, policy, now);
    return { status: done.status, reasonCode: done.reasonCode };
  });
}

/** Director names from a CAC response (strings, or objects with name fields); kept in memory only. */
function directorNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === "string") return item;
    if (!item || typeof item !== "object") return "";
    const record = item as Record<string, unknown>;
    const parts = ["name", "full_name", "fullName", "firstname", "first_name", "firstName", "othername", "other_name", "middle_name", "surname", "lastname", "last_name", "lastName"]
      .map((key) => record[key]).filter((part): part is string => typeof part === "string" && part.trim().length > 0);
    return [...new Set(parts)].join(" ");
  }).filter((name) => name.trim().length > 0).slice(0, 50);
}

/** KYB: CAC registry lookup for the business, by an owner or admin of the organisation. */
export async function submitBusinessVerification(organisationId: string, actorId: string, input: { rcNumber: string; companyType: "BN" | "RC" | "IT" | "LP" | "LLP" }, now = new Date()): Promise<KycOutcome> {
  const membership = await db.organisationMembership.findFirst({ where: { organisationId, userId: actorId, role: { in: ["OWNER", "ADMIN"] } }, select: { id: true } });
  if (!membership) throw new KycError("Only an owner or admin of the business can verify it.");
  // Audit H5: the person verifying the business must be verified themselves, so they can be
  // matched against the company's registered directors.
  const submitter = await db.financialVerification.findUnique({ where: { userId_kind: { userId: actorId, kind: "INDIVIDUAL_KYC" } } });
  if (effectiveStatus(submitter, now) !== "VERIFIED") throw new KycError("Verify your own identity first. The business check confirms you are one of its registered directors.");
  const org = await db.organisation.findUniqueOrThrow({ where: { id: organisationId }, select: { name: true } });
  const v = await db.financialVerification.upsert({ where: { organisationId_kind: { organisationId, kind: "BUSINESS_KYB" } }, update: {}, create: { organisationId, kind: "BUSINESS_KYB", status: "NOT_STARTED" } });
  if (effectiveStatus(v, now) === "VERIFIED") return { status: "VERIFIED", reasonCode: null };
  if (UNDER_REVIEW.includes(v.status)) throw new KycError("The business verification is with our review team.");
  const key = requestKey(v.id, "CAC", `${input.companyType}:${input.rcNumber.trim().toUpperCase()}`);
  const previous = await db.financialVerificationCheck.findUnique({ where: { requestKey: key } });
  if (previous && !RETRYABLE.includes(previous.outcome)) return { status: v.status, reasonCode: v.reasonCode, duplicate: true };
  await db.financialVerification.update({ where: { id: v.id }, data: { status: "PENDING", provider: "PREMBLY", environment: "SANDBOX", reasonCode: "CHECK_IN_PROGRESS" } });
  let result = await premblySandbox().verifyCac(input.rcNumber.trim().toUpperCase(), input.companyType, v.id);
  if (result.outcome === "PASSED") {
    const name = typeof result.data.company_name === "string" ? result.data.company_name : "";
    const status = typeof result.data.company_status === "string" ? result.data.company_status : "";
    const directors = directorNames(result.data.directors);
    if (!name || !companyNamesMatch(org.name, name)) result = { ...result, outcome: "REVIEW", reasonCode: "COMPANY_NAME_MISMATCH" };
    else if (status && !/^active$/i.test(status.trim())) result = { ...result, outcome: "REVIEW", reasonCode: "COMPANY_NOT_ACTIVE" };
    else if (directors.length === 0) result = { ...result, outcome: "REVIEW", reasonCode: "NO_DIRECTORS_RETURNED" };
    else if (!directors.some((director) => matchesVerifiedName(submitter!.verifiedNameTokens, director))) result = { ...result, outcome: "REVIEW", reasonCode: "SUBMITTER_NOT_LISTED_DIRECTOR" };
  }
  const verifiedNameTokens = result.outcome === "PASSED" ? [registeredNameHash(String(result.data.company_name))] : [];
  result = { ...result, data: {} };
  const policy = await kycPolicy();
  return db.$transaction(async (tx) => {
    await recordCheck(tx, v.id, { type: "CAC", key, result });
    const fresh = await tx.financialVerification.findUniqueOrThrow({ where: { id: v.id } });
    const patch: Prisma.FinancialVerificationUpdateInput =
      result.outcome === "PASSED" ? { status: "VERIFIED", level: "CAC", reasonCode: null, verifiedAt: now, expiresAt: policy.validityDays ? new Date(now.getTime() + policy.validityDays * 86_400_000) : null }
      : result.outcome === "REVIEW" ? { status: "REQUIRES_REVIEW", reasonCode: result.reasonCode }
      : result.outcome === "NOT_FOUND" || result.outcome === "INVALID_INPUT" ? (fresh.attempts + 1 >= policy.maxIdAttempts ? { status: "REQUIRES_REVIEW", reasonCode: "TOO_MANY_ATTEMPTS", attempts: fresh.attempts + 1 } : { status: "NOT_STARTED", reasonCode: result.reasonCode, attempts: fresh.attempts + 1 })
      : { status: "PENDING", reasonCode: result.reasonCode };
    const s = await setStatus(tx, fresh, { ...patch, verifiedNameTokens }, { action: result.outcome === "PASSED" ? "KYB_VERIFIED" : "KYB_CHECK_RECORDED", actorId });
    return { status: s.status, reasonCode: s.reasonCode };
  });
}

/**
 * Administrative review (platform ADMIN only). Records the decision as a MANUAL_REVIEW check, so
 * the history shows who decided what and why. A reviewer can verify, restrict, reject, or reopen
 * (NOT_STARTED) so the person can try again.
 */
export async function reviewVerification(verificationId: string, reviewerId: string, decision: "VERIFIED" | "RESTRICTED" | "REJECTED" | "NOT_STARTED", note: string, now = new Date()) {
  const reviewer = await db.user.findUniqueOrThrow({ where: { id: reviewerId }, select: { platformRole: true } });
  if (reviewer.platformRole !== "ADMIN") throw new KycError("Only a platform admin can decide financial verifications.");
  if (note.trim().length < 5) throw new KycError("Add a short reason for the decision.");
  return db.$transaction(async (tx) => {
    const v = await tx.financialVerification.findUniqueOrThrow({ where: { id: verificationId } });
    if (v.userId === reviewerId || (v.organisationId && await tx.organisationMembership.findFirst({
      where: { organisationId: v.organisationId, userId: reviewerId }, select: { id: true },
    }))) throw new KycError("A different admin must review your own or your organisation's verification.");
    if (!["REQUIRES_REVIEW", "RESTRICTED", "PENDING", "REJECTED"].includes(v.status)) throw new KycError(`A ${v.status} verification is not awaiting review.`);
    await recordCheck(tx, v.id, { type: "MANUAL_REVIEW", key: null, provider: "KINTOVO", result: { outcome: decision === "VERIFIED" ? "PASSED" : decision === "NOT_STARTED" ? "PENDING" : "FAILED", providerReference: null, reasonCode: `REVIEW_${decision}` }, reviewedById: reviewerId, note });
    const policy = await kycPolicy(tx);
    const patch: Prisma.FinancialVerificationUpdateInput = decision === "VERIFIED"
      ? { status: "VERIFIED", reasonCode: "MANUAL_REVIEW", reviewedById: reviewerId, verifiedAt: now, expiresAt: policy.validityDays ? new Date(now.getTime() + policy.validityDays * 86_400_000) : null, level: v.level ? `${v.level}+REVIEW` : "REVIEW" }
      : { status: decision, reasonCode: `REVIEW_${decision}`, reviewedById: reviewerId, ...(decision === "NOT_STARTED" ? { attempts: 0 } : {}) };
    return setStatus(tx, v, patch, { action: "KYC_REVIEW_DECISION", actorId: reviewerId, metadata: { decision } });
  });
}

/**
 * A business renamed after KYB goes back to review (audit H5): the verified registry name no
 * longer matches what customers see. Call inside the transaction that renames it.
 */
export async function onOrganisationRenamed(tx: Tx, organisationId: string, actorId: string) {
  const v = await tx.financialVerification.findUnique({ where: { organisationId_kind: { organisationId, kind: "BUSINESS_KYB" } } });
  if (!v || v.status !== "VERIFIED") return;
  await setStatus(tx, v, { status: "REQUIRES_REVIEW", reasonCode: "NAME_CHANGED_AFTER_VERIFICATION" }, { action: "KYB_NAME_CHANGED", actorId });
}

/** The review queue: statuses and check history only (no identity data exists to show). */
export async function verificationsAwaitingReview(limit = 50) {
  return db.financialVerification.findMany({
    where: { status: { in: ["REQUIRES_REVIEW", "RESTRICTED"] } },
    orderBy: { updatedAt: "asc" }, take: limit,
    select: { id: true, kind: true, status: true, reasonCode: true, level: true, environment: true, updatedAt: true, userId: true, organisationId: true, checks: { orderBy: { createdAt: "desc" }, take: 10, select: { checkType: true, outcome: true, reasonCode: true, confidence: true, riskLevel: true, createdAt: true } } },
  });
}

/** Webhook path: an SDK session finished. Confirmed through the secret-key API (applyLivenessSession). */
export async function processPremblyEvent(row: { eventType: string; reference: string | null }): Promise<{ outcome: "PROCESSED" | "IGNORED" | "UNKNOWN_REFERENCE"; note: string }> {
  if (!row.reference) return { outcome: "IGNORED", note: `Not a session event (${row.eventType}).` };
  try {
    const result = await applyLivenessSession(row.reference);
    if (result.outcome === "UNAVAILABLE") throw new Error("Prembly unavailable; will retry.");
    return { outcome: "PROCESSED", note: `Liveness ${result.outcome}; verification is ${result.status}.` };
  } catch (error) {
    if (error instanceof KycError) return { outcome: "UNKNOWN_REFERENCE", note: error.message };
    throw error;
  }
}
