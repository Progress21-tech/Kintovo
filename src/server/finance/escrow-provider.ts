import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Provider-independent escrow and payment boundary (Stage 5A).
 *
 * Stage 5A has NO real provider. The only adapter is a deterministic in-process mock that never
 * makes a network request. Asking for any other provider throws, and the mock itself refuses to
 * run in a production deployment, so no live request or money movement can happen from here.
 * A real adapter is Stage 5B/5C work and needs written provider approval and counsel (DR-002).
 */
/** PROCESSING: the provider accepted a release, refund or split instruction and has not finished it. */
export type ProviderFundingState = "PENDING" | "FUNDED" | "PROCESSING" | "FAILED" | "RELEASED" | "REFUNDED" | "SPLIT";

export type ProviderFundingStatus = {
  providerReference: string;
  state: ProviderFundingState;
  assetCode: string;
  /** Money the provider confirms it holds or held for this funding (milestone + fee + VAT). */
  securedMinor: bigint;
  /** Milestone amount paid to the professional's verified bank account. */
  releasedMinor: bigint;
  /** Milestone amount returned to the business's original payment method or bank account. */
  refundedMinor: bigint;
};

export type CreateFundingInput = { reference: string; assetCode: string; securedMinor: bigint; chargesMinor: bigint; milestoneMinor: bigint };
export type ParsedWebhook = { eventId: string; type: string; providerReference: string };

export interface EscrowProviderAdapter {
  readonly name: string;
  readonly simulated: boolean;
  createFunding(input: CreateFundingInput): Promise<{ providerReference: string }>;
  getStatus(providerReference: string): Promise<ProviderFundingStatus>;
  /**
   * Instructions carry Kintovo's idempotency key. An adapter must make a repeated key a no-op,
   * using the provider's own idempotency support or, where the provider has none, by checking the
   * provider's status and its own record of instructions already sent.
   */
  release(providerReference: string, idempotencyKey: string): Promise<void>;
  refund(providerReference: string, idempotencyKey: string): Promise<void>;
  split(providerReference: string, releaseMinor: bigint, idempotencyKey: string): Promise<void>;
  /** Tells the provider a dispute was opened. The provider (or an independent adjudicator) decides (DR-002 decision 12). */
  openDispute(providerReference: string, idempotencyKey: string): Promise<void>;
  verifyWebhook(rawBody: string, headers: Headers, now?: Date): boolean;
  parseWebhook(rawBody: string): ParsedWebhook;
}

export class ProviderNotApprovedError extends Error {
  constructor(name: string) {
    super(`${name} is not an approved escrow or payment provider. Stage 5A allows only the in-process mock; real providers need written approval and legal review (DR-002).`);
    this.name = "ProviderNotApprovedError";
  }
}

export class ProviderRequestError extends Error {}

/**
 * True in a production deployment. On Vercel, VERCEL_ENV decides: "production" is production;
 * "preview" and "development" are not, so sandbox testing can run on Preview deployments (audit
 * C1, docs/finance/26). Elsewhere, KINTOVO_ENVIRONMENT=production forces production, and
 * KINTOVO_ENVIRONMENT=sandbox (or the test runtime flag) marks a local production build as
 * non-production; otherwise NODE_ENV=production counts as production (fail safe).
 */
export function isProductionDeployment(env: NodeJS.ProcessEnv = process.env) {
  if (env.VERCEL_ENV) return env.VERCEL_ENV === "production";
  if (env.KINTOVO_ENVIRONMENT === "production") return true;
  if (env.KINTOVO_ENVIRONMENT === "sandbox" || env.KINTOVO_TEST_RUNTIME === "1") return false;
  return env.NODE_ENV === "production";
}

/**
 * Founder decision (6 December 2026): the Paystack and Prembly SANDBOX integrations may run on the
 * production deployment, for named tester accounts only, while no live keys exist. Switched on
 * with KINTOVO_PRODUCTION_SANDBOX=true. Live keys stay refused (assertSandboxCredentials), and the
 * mock escrow provider stays refused in production.
 */
export function productionSandboxEnabled(env: NodeJS.ProcessEnv = process.env) {
  return isProductionDeployment(env) && env.KINTOVO_PRODUCTION_SANDBOX === "true";
}

/** Whether sandbox provider calls may be made from this deployment at all. */
export function sandboxCallsAllowed(env: NodeJS.ProcessEnv = process.env) {
  return !isProductionDeployment(env) || productionSandboxEnabled(env);
}

type MockRecord = { status: ProviderFundingStatus; milestoneMinor: bigint; keys: Set<string>; disputes: number };

/**
 * Deterministic mock escrow provider. State lives in this process only. Test helpers simulate
 * what a real provider would do: the business paying, a failure, a provider dispute decision.
 */
export class MockEscrowProvider implements EscrowProviderAdapter {
  readonly name = "MOCK";
  readonly simulated = true;
  private readonly records = new Map<string, MockRecord>();
  private failures = 0;

  constructor(private readonly webhookSecret = process.env.ESCROW_MOCK_WEBHOOK_SECRET ?? "") {}

  private guard() {
    if (isProductionDeployment()) throw new ProviderNotApprovedError("The mock escrow provider (refused in production)");
    if (this.failures > 0) { this.failures -= 1; throw new ProviderRequestError("Mock provider: simulated request failure."); }
  }
  private get(ref: string) {
    const record = this.records.get(ref);
    if (!record) throw new ProviderRequestError(`Mock provider: unknown reference ${ref}.`);
    return record;
  }

  async createFunding(input: CreateFundingInput) {
    this.guard();
    const providerReference = `mock_esc_${input.reference}`;
    if (!this.records.has(providerReference)) {
      this.records.set(providerReference, { milestoneMinor: input.milestoneMinor, keys: new Set(), disputes: 0, status: { providerReference, state: "PENDING", assetCode: input.assetCode, securedMinor: BigInt(0), releasedMinor: BigInt(0), refundedMinor: BigInt(0) } });
    }
    return { providerReference };
  }
  async getStatus(ref: string) { this.guard(); return { ...this.get(ref).status }; }
  /**
   * True when this idempotency key was already applied to the record (the instruction is then a
   * no-op). A key is recorded only when its instruction is applied (`applied`), so a rejected
   * instruction does not use up the key.
   */
  private seen(record: MockRecord, key: string) {
    if (!key) throw new ProviderRequestError("Mock provider: an idempotency key is required.");
    return record.keys.has(key);
  }
  async release(ref: string, key: string) {
    this.guard();
    const record = this.get(ref);
    if (this.seen(record, key)) return;
    if (record.status.state !== "FUNDED") throw new ProviderRequestError(`Mock provider: cannot release from ${record.status.state}.`);
    record.status = { ...record.status, state: "RELEASED", releasedMinor: record.milestoneMinor };
    record.keys.add(key);
  }
  async refund(ref: string, key: string) {
    this.guard();
    const record = this.get(ref);
    if (this.seen(record, key)) return;
    if (record.status.state !== "FUNDED") throw new ProviderRequestError(`Mock provider: cannot refund from ${record.status.state}.`);
    record.status = { ...record.status, state: "REFUNDED", refundedMinor: record.milestoneMinor };
    record.keys.add(key);
  }
  async split(ref: string, releaseMinor: bigint, key: string) {
    this.guard();
    const record = this.get(ref);
    if (this.seen(record, key)) return;
    if (record.status.state !== "FUNDED") throw new ProviderRequestError(`Mock provider: cannot split from ${record.status.state}.`);
    if (releaseMinor < BigInt(0) || releaseMinor > record.milestoneMinor) throw new ProviderRequestError("Mock provider: split amount out of range.");
    record.status = { ...record.status, state: "SPLIT", releasedMinor: releaseMinor, refundedMinor: record.milestoneMinor - releaseMinor };
    record.keys.add(key);
  }
  async openDispute(ref: string, key: string) { this.guard(); const record = this.get(ref); if (this.seen(record, key)) return; record.disputes += 1; record.keys.add(key); }

  // --- Test helpers (simulate the outside world) ---
  /** The business paid; the provider secured `securedMinor` (pass a different amount to simulate a mismatch). */
  simulatePayment(ref: string, securedMinor: bigint) { const record = this.get(ref); record.status = { ...record.status, state: "FUNDED", securedMinor }; }
  simulateFailure(ref: string) { const record = this.get(ref); record.status = { ...record.status, state: "FAILED" }; }
  /** The provider's adjudicator decided a dispute. */
  simulateDecision(ref: string, releaseMinor: bigint) {
    const record = this.get(ref);
    const state: ProviderFundingState = releaseMinor === record.milestoneMinor ? "RELEASED" : releaseMinor === BigInt(0) ? "REFUNDED" : "SPLIT";
    record.status = { ...record.status, state, releasedMinor: releaseMinor, refundedMinor: record.milestoneMinor - releaseMinor };
  }
  /** The provider accepted an instruction but has not completed it yet. */
  simulateProcessing(ref: string) { const record = this.get(ref); record.status = { ...record.status, state: "PROCESSING" }; }
  /** How many distinct dispute notices the provider received for this reference. */
  disputeCount(ref: string) { return this.get(ref).disputes; }
  failNextRequests(count: number) { this.failures = count; }
  reset() { this.records.clear(); this.failures = 0; }

  /** Signs a webhook the way the mock expects: HMAC-SHA256 over "<timestamp>.<body>". */
  signWebhook(rawBody: string, timestamp = Math.floor(Date.now() / 1000)) {
    const signature = createHmac("sha256", this.webhookSecret).update(`${timestamp}.${rawBody}`).digest("hex");
    return `t=${timestamp},v1=${signature}`;
  }
  verifyWebhook(rawBody: string, headers: Headers, now = new Date()) {
    if (!this.webhookSecret) return false;
    const header = headers.get("x-mock-escrow-signature") ?? "";
    const match = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(header);
    if (!match) return false;
    const timestamp = Number(match[1]);
    if (Math.abs(now.getTime() / 1000 - timestamp) > 300) return false; // replay window
    const expected = createHmac("sha256", this.webhookSecret).update(`${timestamp}.${rawBody}`).digest();
    const supplied = Buffer.from(match[2], "hex");
    return supplied.length === expected.length && timingSafeEqual(supplied, expected);
  }
  parseWebhook(rawBody: string): ParsedWebhook {
    const value = JSON.parse(rawBody) as Record<string, unknown>;
    const eventId = typeof value.eventId === "string" ? value.eventId : "";
    const type = typeof value.type === "string" ? value.type : "";
    const providerReference = typeof value.reference === "string" ? value.reference : "";
    if (!eventId || !type || !providerReference || eventId.length > 200 || providerReference.length > 200) throw new ProviderRequestError("Malformed webhook.");
    return { eventId, type, providerReference };
  }
}

let mockSingleton: MockEscrowProvider | null = null;

/** Returns the configured adapter. Stage 5A: only "MOCK" exists; anything else is refused. */
export function getEscrowProvider(name = process.env.ESCROW_PROVIDER ?? "MOCK"): EscrowProviderAdapter {
  if (name.toUpperCase() !== "MOCK") throw new ProviderNotApprovedError(name);
  if (isProductionDeployment()) throw new ProviderNotApprovedError("The mock escrow provider (refused in production)");
  mockSingleton ??= new MockEscrowProvider();
  return mockSingleton;
}

/** Test access to the shared mock. */
export function mockEscrowProvider() {
  const provider = getEscrowProvider("MOCK");
  return provider as MockEscrowProvider;
}
