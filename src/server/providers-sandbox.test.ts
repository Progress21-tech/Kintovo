import "dotenv/config";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

/**
 * Stage 5B sandbox integrations against the database, with Paystack and Prembly replaced by
 * in-test fake servers that follow the documented request/response shapes. No request leaves
 * the process: any URL other than the two fake hosts fails the test.
 *
 * Covers: Paystack payments (success, failure, pending, duplicate and out-of-order webhooks,
 * invalid signatures, amount mismatch), refunds (full, partial, duplicates, uncertain outcome),
 * reconciliation discrepancies, provider downtime, escrow refusal; Prembly checks (success,
 * not found, invalid input, unavailable, rate limit, low balance, duplicates, manual review,
 * blocked/restricted, expiry, liveness via the hosted session, failed and retried callbacks,
 * AML); and that sandbox results can never unlock production permissions.
 */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `s5b_${randomUUID().slice(0, 8)}`;
const n = (v: number | string) => BigInt(v);
const SK = "sk_test_stage5b_fake_secret";
const PREMBLY_PK = "test_pk_stage5b_fake_public";
const TEST_BVN = "22222222226";

type Txn = { reference: string; status: string; amount: number; currency: string; subaccount: string | null; fees: number; id: number };
type Refund = { id: number; status: string; amount: number; transaction_reference: string; createdAt: string };

/** Fake Paystack API (shapes from the Paystack OpenAPI specification). */
class FakePaystack {
  txns = new Map<string, Txn>();
  refunds: Refund[] = [];
  down = false;
  /** Create the refund, then answer 503 (an uncertain outcome for the caller). */
  refundThenFail = false;
  /** Simulates the refund list lagging behind (a refund that exists but isn't listed yet). */
  hideRefunds = false;
  refundPosts = 0;
  accountName = "OKAFOR ADA LOVELACE";
  private nextId = 1000;
  pay(reference: string, overrides: Partial<Txn> = {}) { const t = this.txns.get(reference)!; Object.assign(t, { status: "success", fees: 15000 }, overrides); }
  setStatus(reference: string, status: string) { this.txns.get(reference)!.status = status; }
  handle(url: URL, method: string, body: Record<string, unknown>): { status: number; json: unknown } {
    if (this.down) return { status: 503, json: { status: false, message: "Service unavailable" } };
    const path = url.pathname;
    const ok = (data: unknown, meta?: unknown) => ({ status: 200, json: { status: true, message: "ok", data, ...(meta ? { meta } : {}) } });
    const txnData = (t: Txn) => ({ id: t.id, reference: t.reference, status: t.status, amount: t.amount, currency: t.currency, fees: t.fees, paid_at: t.status === "success" ? new Date().toISOString() : null, subaccount: t.subaccount ? { subaccount_code: t.subaccount } : {} });
    if (method === "POST" && path === "/transaction/initialize") {
      const reference = String(body.reference);
      if (this.txns.has(reference)) return { status: 400, json: { status: false, message: "Duplicate Transaction Reference", code: "duplicate_reference", type: "validation_error" } };
      this.txns.set(reference, { reference, status: "abandoned", amount: Number(body.amount), currency: String(body.currency), subaccount: (body.subaccount as string) ?? null, fees: 0, id: this.nextId++ });
      return ok({ authorization_url: `https://checkout.paystack.com/${reference}`, access_code: "ac_test", reference });
    }
    let m = /^\/transaction\/verify\/(.+)$/.exec(path);
    if (method === "GET" && m) { const t = this.txns.get(decodeURIComponent(m[1])); return t ? ok(txnData(t)) : { status: 404, json: { status: false, message: "Transaction reference not found" } }; }
    if (method === "GET" && path === "/transaction") {
      const size = Number(url.searchParams.get("per_page") ?? 50); // perPage is ignored, as in the spec
      const page = Number(url.searchParams.get("page") ?? 1);
      const all = [...this.txns.values()];
      return ok(all.slice((page - 1) * size, page * size).map(txnData), { pageCount: Math.max(1, Math.ceil(all.length / size)), page });
    }
    if (method === "POST" && path === "/refund") {
      this.refundPosts += 1;
      const t = this.txns.get(String(body.transaction));
      if (!t || t.status !== "success") return { status: 400, json: { status: false, message: "Transaction has not been completed", code: "invalid_transaction" } };
      const refund: Refund = { id: this.nextId++, status: "pending", amount: Number(body.amount ?? t.amount), transaction_reference: t.reference, createdAt: new Date().toISOString() };
      this.refunds.push(refund);
      if (this.refundThenFail) { this.refundThenFail = false; return { status: 503, json: { status: false, message: "Gateway timeout" } }; }
      return ok(refund);
    }
    m = /^\/refund\/(\d+)$/.exec(path);
    if (method === "GET" && m) { const r = this.refunds.find((x) => x.id === Number(m![1])); return r ? ok(r) : { status: 404, json: { status: false, message: "Refund not found" } }; }
    if (method === "GET" && path === "/refund") return ok(this.hideRefunds ? [] : this.refunds, { pageCount: 1 });
    if (method === "GET" && path === "/bank/resolve") return ok({ account_number: url.searchParams.get("account_number"), account_name: this.accountName });
    if (method === "POST" && path === "/subaccount") return ok({ subaccount_code: `ACCT_${run}_${this.nextId++}`, business_name: body.business_name });
    return { status: 404, json: { status: false, message: "Not found" } };
  }
  sign(rawBody: string) { return createHmac("sha512", SK).update(rawBody).digest("hex"); }
}

/** Fake Prembly API (shapes and codes from docs.prembly.com). */
class FakePrembly {
  next: { status: number; json: Record<string, unknown> }[] = [];
  sessions = new Map<string, { verification_status: string; confidence_score: number; user_ref: string }>();
  sessionDown = false;
  calls = 0;
  /** Selfie flow: face match result, liveness score, or "no face" (HTTP 422). */
  faceMatch = true;
  livenessPct = 96;
  noFace = false;
  person = { firstName: "Ada", lastName: "Okafor", middleName: "Lovelace" };
  company: Record<string, unknown> = { company_name: "BRIGHTWORKS STUDIO LIMITED", company_status: "ACTIVE", directors: [{ firstname: "BOLA", surname: "BUSINESS" }, { name: "TEMI ADE" }] };
  handle(url: URL, method: string): { status: number; json: unknown } {
    this.calls += 1;
    if (method === "GET") {
      const m = /sdk\/sessions\/([^/]+)\/$/.exec(url.pathname);
      if (this.sessionDown) return { status: 503, json: { status: false, message: "unavailable" } };
      const s = m ? this.sessions.get(decodeURIComponent(m[1])) : undefined;
      return s ? { status: 200, json: { status: true, response: { session_id: m![1], ...s } } } : { status: 404, json: { status: false, message: "not found" } };
    }
    const queued = this.next.shift();
    if (queued) return queued;
    const ref = { reference: `prembly_${randomUUID().slice(0, 8)}` };
    if (url.pathname.includes("cac_basic")) return { status: 200, json: { status: true, response_code: "00", message: "Verification successful (test data)", verification: { status: "VERIFIED", ...ref }, data: { ...this.company, rc_number: "1234567", company_type: "RC" } } };
    if (url.pathname.includes("_w_face/")) {
      if (this.noFace) return { status: 422, json: { status: false, message: "No face detected" } };
      return { status: 200, json: { status: true, response_code: "00", verification: { status: "VERIFIED", ...ref }, data: { ...this.person, dateOfBirth: "1990-01-01", photo: "BASE64PHOTO", face_data: { status: this.faceMatch, message: this.faceMatch ? "Face Match" : "Face Mismatch", confidence: 0.91, response_code: "00" } } } };
    }
    if (url.pathname.includes("liveliness_check")) return { status: 200, json: { status: true, response_code: "00", data: { confidence: this.livenessPct / 100, confidence_in_percentage: this.livenessPct } } };
    if (url.pathname.includes("aml_screening")) return { status: 200, json: { status: true, response_code: "00", verification: { status: "VERIFIED", ...ref }, data: { is_pep: false, is_sanctioned: false, is_fatf: false, rule_evaluation: { risk_level: "low", requires_manual_review: false } } } };
    return { status: 200, json: { status: true, response_code: "00", message: "Verification successful (test data)", verification: { status: "VERIFIED", ...ref }, data: { ...this.person, dateOfBirth: "1990-01-01", phoneNumber: "08000000000" } } };
  }
  queue(status: number, json: Record<string, unknown>) { this.next.push({ status, json }); }
  sign(rawBody: string) { return createHmac("sha256", PREMBLY_PK).update(rawBody).digest("base64"); }
}

describe("Stage 5B sandbox: Paystack and Prembly", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  let collections: typeof import("./finance/collections");
  let kyc: typeof import("./finance/kyc");
  let funding: typeof import("./finance/funding");
  let events: typeof import("./finance/provider-events");
  const paystack = new FakePaystack();
  const prembly = new FakePrembly();
  const originalFetch = globalThis.fetch;
  const foreignCalls: string[] = [];
  const started = new Date();
  const envBefore = { ...process.env };
  const SETTINGS = ["payment_model", "platform_fee", "vat_on_platform_fee", "kyc_policy", "processor_fee_estimate"];
  const settingsBefore = new Map<string, unknown>();
  const ids = { users: [] as string[], orgs: [] as string[], projects: [] as string[], profiles: [] as string[], milestones: [] as string[], fundings: [] as string[] };
  let owner = "", pro = "", admin = "", org = "", project = "", profile = "";

  const setSetting = (key: string, value: object) => db.platformSetting.upsert({ where: { key }, update: { value, updatedById: owner }, create: { key, value, updatedById: owner } });
  async function newUser(name: string, extra: Record<string, unknown> = {}) {
    const user = await db.user.create({ data: { name, email: `${run}-${randomUUID().slice(0, 6)}@example.test`, passwordHash: "x", ...extra } });
    ids.users.push(user.id);
    return user;
  }

  before(async () => {
    Object.assign(process.env, {
      PAYSTACK_SANDBOX_ENABLED: "true", PAYSTACK_SECRET_KEY: SK, PAYSTACK_SUBACCOUNTS_ENABLED: "true",
      PREMBLY_SANDBOX_ENABLED: "true", PREMBLY_SECRET_KEY: "test_sk_stage5b_fake_secret", PREMBLY_PUBLIC_KEY: PREMBLY_PK, PREMBLY_ORGANISATION_ID: "org_test",
      KYC_REQUEST_KEY_SECRET: "stage5b-test-request-key-secret-0123456789",
    });
    delete process.env.VERCEL_ENV;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      const method = (init?.method ?? "GET").toUpperCase();
      const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      let reply: { status: number; json: unknown };
      if (url.host === "api.paystack.co") reply = paystack.handle(url, method, body);
      else if (url.host === "api.prembly.com") reply = prembly.handle(url, method);
      else { foreignCalls.push(url.host); throw new Error(`Unexpected network call to ${url.host}`); }
      return new Response(JSON.stringify(reply.json), { status: reply.status, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    ({ db } = await import("./db"));
    collections = await import("./finance/collections");
    kyc = await import("./finance/kyc");
    funding = await import("./finance/funding");
    events = await import("./finance/provider-events");
    (await import("./finance/paystack")).resetPaystackSandbox();
    (await import("./finance/prembly")).resetPremblySandbox();
    for (const key of SETTINGS) { const row = await db.platformSetting.findUnique({ where: { key } }); settingsBefore.set(key, row ? row.value : undefined); }
    owner = (await newUser("Bola Business")).id;
    pro = (await newUser("Ada Lovelace Okafor")).id;
    admin = (await newUser("Review Admin", { platformRole: "ADMIN" })).id;
    const o = await db.organisation.create({ data: { name: "Brightworks Studio Ltd", memberships: { create: { userId: owner, role: "OWNER", canApproveSpend: true } } } });
    org = o.id; ids.orgs.push(org);
    project = (await db.project.create({ data: { organisationId: org, createdById: owner, title: `${run} project`, status: "ACTIVE" } })).id; ids.projects.push(project);
    profile = (await db.professionalProfile.create({ data: { userId: pro, categories: [], skills: [], languages: [] } })).id; ids.profiles.push(profile);
    await setSetting("payment_model", { model: "PAY_AFTER_APPROVAL" });
    await setSetting("kyc_policy", { requireFaceMatch: false });
    await db.platformSetting.deleteMany({ where: { key: "processor_fee_estimate" } });
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    for (const key of Object.keys(process.env)) if (!(key in envBefore)) delete process.env[key];
    Object.assign(process.env, envBefore);
    const attempts = await db.paymentAttempt.findMany({ where: { fundingId: { in: ids.fundings } }, select: { id: true } });
    await db.paymentRefund.deleteMany({ where: { attemptId: { in: attempts.map((a) => a.id) } } });
    await db.paymentAttempt.deleteMany({ where: { fundingId: { in: ids.fundings } } });
    const journals = await db.journalEntry.findMany({ where: { sourceId: { in: ids.fundings } }, select: { id: true } });
    await db.journalEntry.deleteMany({ where: { id: { in: journals.map((j) => j.id) } } });
    await db.ledgerAccount.deleteMany({ where: { ownerType: "FUNDING", ownerId: { in: ids.fundings } } });
    for (const id of ids.fundings) await db.outboxEvent.deleteMany({ where: { idempotencyKey: { contains: id } } });
    await db.outboxEvent.deleteMany({ where: { type: { in: ["payment.sync-attempt", "payment.refund-retry"] }, createdAt: { gte: started } } });
    await db.providerEvent.deleteMany({ where: { provider: { in: ["PAYSTACK", "PREMBLY"] }, receivedAt: { gte: started } } });
    await db.providerCallLog.deleteMany({ where: { provider: { in: ["PAYSTACK", "PREMBLY"] }, createdAt: { gte: started } } });
    const recRuns = await db.reconciliationRun.findMany({ where: { scope: "PAYMENT_COLLECTION", startedAt: { gte: started } }, select: { id: true } });
    await db.reconciliationRun.deleteMany({ where: { id: { in: recRuns.map((r) => r.id) } } });
    await db.milestoneFunding.deleteMany({ where: { id: { in: ids.fundings } } });
    await db.milestoneFundingEvent.deleteMany({ where: { fundingId: { in: ids.fundings } } });
    const verifications = await db.financialVerification.findMany({ where: { OR: [{ userId: { in: ids.users } }, { organisationId: { in: ids.orgs } }] }, select: { id: true } });
    await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...ids.fundings, ...verifications.map((v) => v.id)] } }, { actorId: { in: ids.users } }, { createdAt: { gte: started }, action: { startsWith: "PAYMENT_" } }, { createdAt: { gte: started }, action: { startsWith: "PROVIDER_EVENT" } }] } });
    await db.financialVerification.deleteMany({ where: { id: { in: verifications.map((v) => v.id) } } });
    await db.milestone.deleteMany({ where: { id: { in: ids.milestones } } });
    await db.professionalProfile.deleteMany({ where: { id: { in: ids.profiles } } });
    await db.project.deleteMany({ where: { id: { in: ids.projects } } });
    await db.organisationMembership.deleteMany({ where: { organisationId: { in: ids.orgs } } });
    await db.organisation.deleteMany({ where: { id: { in: ids.orgs } } });
    for (const key of SETTINGS) {
      const value = settingsBefore.get(key);
      if (value === undefined) await db.platformSetting.deleteMany({ where: { key } });
      else await db.platformSetting.update({ where: { key }, data: { value: value as object } });
    }
    await db.user.deleteMany({ where: { id: { in: ids.users } } });
  });

  /** A DUE pay-after-approval milestone of `naira` with a hypothetical 8% test snapshot (not an approved rate). */
  async function dueFunding(naira: number) {
    const m = await db.milestone.create({ data: { projectId: project, assignedProfileId: profile, title: `${run} m${ids.milestones.length}`, amount: naira, currency: "NGN", platformFeeBps: 800, feeSnapshotSource: "CURRENT_RATE:test" } });
    ids.milestones.push(m.id);
    const created = await db.$transaction((tx) => funding.createFundingForMilestone(tx, m.id));
    assert.ok(created.funding, created.reason);
    ids.fundings.push(created.funding!.id);
    await db.$transaction((tx) => funding.onMilestoneApproved(tx, m.id, owner));
    return db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding!.id } });
  }
  const ownerActor = async () => ({ id: owner, email: (await db.user.findUniqueOrThrow({ where: { id: owner } })).email });
  async function paystackWebhook(event: string, data: Record<string, unknown>, signature?: string) {
    const rawBody = JSON.stringify({ event, data });
    return events.ingestSandboxProviderEvent({ provider: "PAYSTACK", rawBody, headers: new Headers({ "x-paystack-signature": signature ?? paystack.sign(rawBody) }) });
  }
  async function ledger(fundingId: string) {
    const rows = await db.ledgerPosting.findMany({ where: { journalEntry: { sourceId: fundingId } }, include: { account: true } });
    const by = (purpose: string) => rows.filter((r) => r.account.purpose === purpose).reduce((s, r) => s + r.amountMinor, n(0));
    return { by, total: rows.reduce((s, r) => s + r.amountMinor, n(0)), count: rows.length };
  }
  const verificationOf = (userId: string) => db.financialVerification.findUniqueOrThrow({ where: { userId_kind: { userId, kind: "INDIVIDUAL_KYC" } } });

  // ---------------------------------------------------------------- Prembly: KYC / KYB

  test("KYC: BVN match → liveness required → hosted liveness passes → VERIFIED (sandbox); nothing identifying is stored", async () => {
    const first = await kyc.submitIndividualIdentity(pro, { idType: "BVN", idNumber: TEST_BVN });
    assert.deepEqual([first.status, first.reasonCode], ["PENDING", "LIVENESS_REQUIRED"]);
    const v = await verificationOf(pro);
    assert.equal(v.environment, "SANDBOX");
    prembly.sessions.set(`sess_${run}_ok`, { verification_status: "VERIFIED", confidence_score: 0.97, user_ref: v.id });
    const live = await kyc.applyLivenessSession(`sess_${run}_ok`, v.id);
    assert.equal(live.status, "VERIFIED");
    const done = await verificationOf(pro);
    assert.equal(done.level, "ID+LIVENESS");
    const { verifiedBeneficiary } = await import("./wallet-beneficiary");
    assert.equal(await verifiedBeneficiary({ kind: "user", id: pro }, "Okafor Ada Lovelace"), true);
    assert.equal(await verifiedBeneficiary({ kind: "user", id: pro }, "Ada Okafor Other"), false);
    const checks = await db.financialVerificationCheck.findMany({ where: { verificationId: v.id } });
    assert.deepEqual(checks.map((c) => c.checkType).sort(), ["BVN", "FACE_LIVENESS"]);
    assert.ok(!JSON.stringify(checks).includes(TEST_BVN), "the BVN is never stored");
    assert.ok(!JSON.stringify(checks).toLowerCase().includes("1990-01-01"), "returned identity data is never stored");
    const logs = await db.providerCallLog.findMany({ where: { provider: "PREMBLY", createdAt: { gte: started } } });
    assert.ok(logs.length >= 2 && !JSON.stringify(logs).includes(TEST_BVN), "the call log has no identity numbers");
  });

  test("KYC: a repeated identical request is not sent again; not-found counts attempts and then goes to review", async () => {
    const user = await newUser("Chinedu Eze");
    for (let i = 0; i < 3; i++) prembly.queue(200, { status: false, response_code: "01", message: "Record not found" });
    const before = prembly.calls;
    const a = await kyc.submitIndividualIdentity(user.id, { idType: "NIN", idNumber: "11111111111" });
    assert.deepEqual([a.status, a.reasonCode], ["NOT_STARTED", "ID_NOT_FOUND"]);
    const dup = await kyc.submitIndividualIdentity(user.id, { idType: "NIN", idNumber: "11111111111" });
    assert.equal(dup.duplicate, true);
    assert.equal(prembly.calls - before, 1, "the duplicate was answered without calling the provider (no second charge)");
    await kyc.submitIndividualIdentity(user.id, { idType: "NIN", idNumber: "11111111112" });
    const third = await kyc.submitIndividualIdentity(user.id, { idType: "NIN", idNumber: "11111111113" });
    assert.deepEqual([third.status, third.reasonCode], ["REQUIRES_REVIEW", "TOO_MANY_ATTEMPTS"]);
    await assert.rejects(kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: TEST_BVN }), /review team/);
  });

  test("KYC: invalid input, provider unavailable, rate limit and low balance leave it pending (retryable), then succeed", async () => {
    const user = await newUser("Ada Lovelace Okafor");
    const bad = await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "123" });
    assert.equal(bad.reasonCode, "BVN_FORMAT");
    prembly.queue(200, { status: false, response_code: "02", message: "Source unavailable" });
    assert.deepEqual(Object.values(await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222227" })).slice(0, 2), ["PENDING", "SOURCE_UNAVAILABLE"]);
    prembly.queue(503, { message: "down" });
    assert.equal((await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222227" })).reasonCode, "PROVIDER_UNAVAILABLE");
    prembly.queue(429, { status: false, message: "Request was throttled.", errors: { code: "throttled", wait_seconds: 42 } });
    assert.equal((await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222227" })).reasonCode, "PROVIDER_RATE_LIMITED");
    prembly.queue(400, { status: false, response_code: "04", message: "Wallet balance too low" });
    assert.equal((await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222227" })).reasonCode, "PROVIDER_BALANCE_LOW");
    prembly.queue(402, { status: false, response_code: "03", message: "Insufficient balance" });
    assert.equal((await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222227" })).reasonCode, "PROVIDER_BALANCE_LOW");
    const v = await verificationOf(user.id);
    assert.ok(await db.auditLog.findFirst({ where: { entityId: v.id, action: "KYC_PROVIDER_BALANCE_LOW" } }), "low balance raises an operations alert");
    const ok = await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222227" });
    assert.equal(ok.reasonCode, "LIVENESS_REQUIRED", "the same request goes through once the provider recovers");
    assert.equal((await db.financialVerificationCheck.findMany({ where: { verificationId: v.id, checkType: "BVN" } })).length, 2, "retries update one check row per input");
  });

  test("KYC: name mismatch goes to manual review; only an admin decides, with a reason in the history", async () => {
    const user = await newUser("Musa Bello");
    const r = await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222228" });
    assert.deepEqual([r.status, r.reasonCode], ["REQUIRES_REVIEW", "NAME_MISMATCH"]);
    const v = await verificationOf(user.id);
    assert.ok((await kyc.verificationsAwaitingReview(500)).some((q) => q.id === v.id));
    await assert.rejects(kyc.reviewVerification(v.id, owner, "VERIFIED", "Looks fine to me"), /admin/);
    const decided = await kyc.reviewVerification(v.id, admin, "VERIFIED", "Name on BVN is the legal name; profile uses a short name.");
    assert.equal(decided.status, "VERIFIED");
    const review = await db.financialVerificationCheck.findFirst({ where: { verificationId: v.id, checkType: "MANUAL_REVIEW" } });
    assert.equal(review?.reviewedById, admin);
  });

  test("KYC: a blocked BVN is RESTRICTED; restricted and expired statuses deny new financial actions", async () => {
    const { financialPermission } = await import("./finance/verification");
    const user = await newUser("Tunde Ade");
    prembly.queue(200, { status: false, response_code: "07", message: "BVN blocked or watchlisted" });
    const r = await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222229" });
    assert.equal(r.status, "RESTRICTED");
    const v = await verificationOf(user.id);
    assert.equal(financialPermission("ACCEPT_PAYMENT_TERMS", v, new Date(), false), "DENIED");
    assert.equal(financialPermission("RECEIVE_RELEASE", v, new Date(), false), "HELD");
    const expired = { status: "VERIFIED" as const, expiresAt: new Date(Date.now() - 1000), environment: "SANDBOX" as const };
    assert.equal(financialPermission("FUND_MILESTONE", expired, new Date(), false), "DENIED");
  });

  test("KYC: liveness borderline → review; another person's session is refused; failed callback is retried", async () => {
    const user = await newUser("Ngozi Okafor Ada");
    prembly.person = { firstName: "Ngozi", lastName: "Okafor", middleName: "Ada" };
    await kyc.submitIndividualIdentity(user.id, { idType: "BVN", idNumber: "22222222230" });
    prembly.person = { firstName: "Ada", lastName: "Okafor", middleName: "Lovelace" };
    const v = await verificationOf(user.id);
    const mine = await verificationOf(pro);
    prembly.sessions.set(`sess_${run}_other`, { verification_status: "VERIFIED", confidence_score: 0.99, user_ref: mine.id });
    await assert.rejects(kyc.applyLivenessSession(`sess_${run}_other`, v.id), /does not belong/);
    // Callback: the first delivery fails (session lookup down), Prembly retries, the retry succeeds.
    prembly.sessions.set(`sess_${run}_mid`, { verification_status: "VERIFIED", confidence_score: 0.8, user_ref: v.id });
    const body = JSON.stringify({ status: "success", response_code: "00", verification: { status: "VERIFIED" }, data: { widget_info: { session_id: `sess_${run}_mid` } }, completed_at: new Date().toISOString() });
    const headers = () => new Headers({ "x-prembly-signature": prembly.sign(body) });
    prembly.sessionDown = true;
    const first = await events.ingestSandboxProviderEvent({ provider: "PREMBLY", rawBody: body, headers: headers() });
    assert.equal(first.status, 500, "a failed processing asks Prembly to retry");
    prembly.sessionDown = false;
    const retry = await events.ingestSandboxProviderEvent({ provider: "PREMBLY", rawBody: body, headers: headers() });
    assert.equal(retry.outcome, "PROCESSED");
    assert.deepEqual([(await verificationOf(user.id)).status, (await verificationOf(user.id)).reasonCode], ["REQUIRES_REVIEW", "LIVENESS_BORDERLINE"]);
    assert.equal((await events.ingestSandboxProviderEvent({ provider: "PREMBLY", rawBody: body, headers: headers() })).outcome, "DUPLICATE");
    const forged = await events.ingestSandboxProviderEvent({ provider: "PREMBLY", rawBody: body, headers: new Headers({ "x-prembly-signature": Buffer.alloc(32).toString("base64") }) });
    assert.equal(forged.status, 401);
  });

  test("KYC: AML screening runs only when the policy requires it, and a match goes to review", async () => {
    const user = await newUser("Ifeoma Nnaji");
    await assert.rejects(kyc.runAmlScreening(user.id), /not switched on/);
    await setSetting("kyc_policy", { requireLiveness: false, requireAml: true, requireFaceMatch: false });
    prembly.person = { firstName: "Ifeoma", lastName: "Nnaji", middleName: "" };
    const id = await kyc.submitIndividualIdentity(user.id, { idType: "NIN", idNumber: "33333333333" });
    prembly.person = { firstName: "Ada", lastName: "Okafor", middleName: "Lovelace" };
    assert.equal(id.reasonCode, "AML_REQUIRED");
    prembly.queue(200, { status: true, response_code: "00", verification: { reference: "aml1" }, data: { is_pep: true, is_sanctioned: false, rule_evaluation: { risk_level: "high", requires_manual_review: true } } });
    const aml = await kyc.runAmlScreening(user.id);
    assert.deepEqual([aml.status, aml.reasonCode], ["REQUIRES_REVIEW", "SCREENING_MATCH"]);
    await setSetting("kyc_policy", { requireFaceMatch: false });
  });

  test("KYB: CAC match, active, submitter verified and a listed director → VERIFIED; otherwise refused or reviewed", async () => {
    await assert.rejects(kyc.submitBusinessVerification(org, pro, { rcNumber: "1234567", companyType: "RC" }), /owner or admin/);
    await assert.rejects(kyc.submitBusinessVerification(org, owner, { rcNumber: "1234567", companyType: "RC" }), /Verify your own identity first/);
    await db.financialVerification.create({ data: { userId: owner, kind: "INDIVIDUAL_KYC", status: "VERIFIED", environment: "SANDBOX", level: "ID", verifiedAt: new Date(), verifiedNameTokens: kyc.nameTokenHashes("Bola Business") } });
    const r = await kyc.submitBusinessVerification(org, owner, { rcNumber: "1234567", companyType: "RC" });
    const { verifiedBeneficiary } = await import("./wallet-beneficiary");
    assert.equal(await verifiedBeneficiary({ kind: "organisation", id: org }, "Brightworks Studio Ltd"), true);
    assert.equal(await verifiedBeneficiary({ kind: "organisation", id: org }, "Brightworks Studio 2 Ltd"), false);
    assert.equal(r.status, "VERIFIED");
    const other = await db.organisation.create({ data: { name: "Lagos Fresh Foods", memberships: { create: { userId: owner, role: "OWNER" } } } });
    ids.orgs.push(other.id);
    const mismatch = await kyc.submitBusinessVerification(other.id, owner, { rcNumber: "7654321", companyType: "RC" });
    assert.deepEqual([mismatch.status, mismatch.reasonCode], ["REQUIRES_REVIEW", "COMPANY_NAME_MISMATCH"]);
    const third = await db.organisation.create({ data: { name: "Brightworks Studio", memberships: { create: { userId: owner, role: "OWNER" } } } });
    ids.orgs.push(third.id);
    const before = prembly.company;
    prembly.company = { ...before, directors: [{ name: "SOMEONE ELSE" }] };
    const notDirector = await kyc.submitBusinessVerification(third.id, owner, { rcNumber: "1234568", companyType: "RC" });
    prembly.company = before;
    assert.deepEqual([notDirector.status, notDirector.reasonCode], ["REQUIRES_REVIEW", "SUBMITTER_NOT_LISTED_DIRECTOR"]);
  });

  // ---------------------------------------------------------------- Prembly: selfie face check

  test("selfie: ID + face match + liveness pass → VERIFIED without admin review; the photo is never stored", async () => {
    const SELFIE = `data:image/jpeg;base64,${"Q".repeat(4000)}`;
    await setSetting("kyc_policy", {}); // the default policy: liveness and face match required
    try {
      const user = await newUser("Ada Lovelace Okafor");
      const r = await kyc.submitIdentityWithSelfie(user.id, { idType: "NIN", idNumber: "44444444441", image: SELFIE });
      assert.deepEqual([r.status, r.reasonCode], ["VERIFIED", null]);
      const v = await verificationOf(user.id);
      assert.equal(v.level, "ID+LIVENESS");
      const checks = await db.financialVerificationCheck.findMany({ where: { verificationId: v.id } });
      assert.deepEqual(checks.map((c) => `${c.checkType}:${c.outcome}`).sort(), ["FACE_LIVENESS:PASSED", "FACE_MATCH:PASSED", "NIN:PASSED"]);
      const stored = JSON.stringify([checks, await db.auditLog.findMany({ where: { entityId: v.id } }), await db.providerCallLog.findMany({ where: { provider: "PREMBLY", createdAt: { gte: started } } })]);
      assert.ok(!stored.includes("data:image") && !stored.includes("QQQQ"), "the selfie is never stored");
      assert.ok(!stored.includes("44444444441") && !stored.includes("BASE64PHOTO"), "neither the NIN nor the ID photo is stored");
    } finally {
      await setSetting("kyc_policy", { requireFaceMatch: false });
    }
  });

  test("selfie: a face mismatch or no face lets the person retry; borderline liveness goes to review", async () => {
    const selfie = (c: string) => `data:image/jpeg;base64,${c.repeat(4000)}`;
    await setSetting("kyc_policy", {});
    try {
      const a = await newUser("Ada Lovelace Okafor");
      prembly.faceMatch = false;
      const miss = await kyc.submitIdentityWithSelfie(a.id, { idType: "BVN", idNumber: "44444444442", image: selfie("A") });
      assert.deepEqual([miss.status, miss.reasonCode], ["NOT_STARTED", "FACE_NOT_MATCHED"]);
      const again = await kyc.submitIdentityWithSelfie(a.id, { idType: "BVN", idNumber: "44444444442", image: selfie("A") });
      assert.equal(again.duplicate, true, "the same photo again is not re-sent (no second billed call)");
      prembly.faceMatch = true;
      const ok = await kyc.submitIdentityWithSelfie(a.id, { idType: "BVN", idNumber: "44444444442", image: selfie("B") });
      assert.equal(ok.status, "VERIFIED", "a new selfie that matches verifies the person");

      const b = await newUser("Ada Lovelace Okafor");
      prembly.noFace = true;
      const noFace = await kyc.submitIdentityWithSelfie(b.id, { idType: "NIN", idNumber: "44444444443", image: selfie("C") });
      prembly.noFace = false;
      assert.deepEqual([noFace.status, noFace.reasonCode], ["NOT_STARTED", "FACE_NOT_DETECTED"]);
      const bChecks = await db.financialVerificationCheck.findMany({ where: { verification: { userId: b.id } } });
      assert.ok(!bChecks.some((c) => c.outcome === "PASSED"), "an unusable photo never records a passed ID check");

      const c = await newUser("Ada Lovelace Okafor");
      prembly.livenessPct = 80;
      const borderline = await kyc.submitIdentityWithSelfie(c.id, { idType: "NIN", idNumber: "44444444444", image: selfie("D") });
      prembly.livenessPct = 96;
      assert.deepEqual([borderline.status, borderline.reasonCode], ["REQUIRES_REVIEW", "LIVENESS_BORDERLINE"]);

      await assert.rejects(kyc.submitIdentityWithSelfie(a.id, { idType: "NIN", idNumber: "44444444445", image: "data:image/gif;base64,AAAA" }).then(() => { throw new Error("verified users return early"); }), /verified users return early/);
      const d = await newUser("Ada Lovelace Okafor");
      await assert.rejects(kyc.submitIdentityWithSelfie(d.id, { idType: "NIN", idNumber: "44444444446", image: "data:image/gif;base64,AAAA" }), /clear photo/);
    } finally {
      prembly.faceMatch = true; prembly.noFace = false; prembly.livenessPct = 96;
      await setSetting("kyc_policy", { requireFaceMatch: false });
    }
  });

  // ---------------------------------------------------------------- Paystack: payout accounts

  test("payout account: resolved name must match; only bank code, last 4 digits and the bank's name are stored", async () => {
    const { registerPayoutAccount } = await import("./finance/payout-accounts");
    paystack.accountName = "SOMEONE ELSE ENTIRELY";
    const review = await registerPayoutAccount(pro, { bankCode: "058", accountNumber: "0123456789" });
    assert.equal(review.status, "REQUIRES_REVIEW");
    assert.equal(review.accountName, "", "someone else's account name is never stored");
    paystack.accountName = "OKAFOR ADA LOVELACE";
    const ok = await registerPayoutAccount(pro, { bankCode: "058", accountNumber: "0123456789" });
    assert.equal(ok.status, "ACTIVE");
    assert.ok(ok.subaccountCode?.startsWith("ACCT_"));
    assert.equal(ok.accountLast4, "6789");
    assert.ok(!JSON.stringify(await db.payoutAccount.findMany({ where: { userId: pro } })).includes("0123456789"), "the full account number is never stored");
    assert.ok((await verificationOf(pro)).bankAccountVerifiedAt, "bank account now verified for receiving payments");
    const calls = await db.providerCallLog.findMany({ where: { provider: "PAYSTACK", operation: "bank.resolve" } });
    assert.ok(calls.length > 0 && calls.every((c) => c.path === "/bank/resolve"), "logged without the query string");
  });

  // ---------------------------------------------------------------- Paystack: payments

  test("escrow fundings are never sent through Paystack", async () => {
    await setSetting("payment_model", { model: "THIRD_PARTY_ESCROW" });
    const m = await db.milestone.create({ data: { projectId: project, assignedProfileId: profile, title: `${run} escrow`, amount: 50000, currency: "NGN", platformFeeBps: 800 } });
    ids.milestones.push(m.id);
    const f = (await db.$transaction((tx) => funding.createFundingForMilestone(tx, m.id))).funding!;
    ids.fundings.push(f.id);
    await setSetting("payment_model", { model: "PAY_AFTER_APPROVAL" });
    const before = paystack.txns.size;
    await assert.rejects(collections.initiateCollection(f.id, await ownerActor()), /Escrow fundings are never collected/);
    await assert.rejects(collections.requestCollectionRefund(f.id, { idempotencyKey: `${run}-escrow-refund`, actorId: owner, reason: "x" }), /Escrow fundings/);
    assert.equal(paystack.txns.size, before, "nothing reached Paystack");
  });

  test("successful payment: split leaves the professional exactly the milestone; webhook confirmed by verify; duplicates and late events change nothing", async () => {
    const f = await dueFunding(200000);
    assert.equal(f.status, "DUE");
    const started1 = await collections.initiateCollection(f.id, await ownerActor());
    assert.match(started1.authorizationUrl ?? "", /^https:\/\/checkout\.paystack\.com\//);
    const again = await collections.initiateCollection(f.id, await ownerActor());
    assert.equal(again.reference, started1.reference, "a second click reuses the open attempt");
    const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { reference: started1.reference } });
    assert.equal(attempt.recipientMinor, f.milestoneAmountMinor);
    assert.equal(paystack.txns.get(attempt.reference)!.subaccount, attempt.subaccountCode);
    paystack.pay(attempt.reference);
    const hook = await paystackWebhook("charge.success", { reference: attempt.reference, status: "success", amount: 1 }); // body amount ignored
    assert.equal(hook.outcome, "PROCESSED");
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } });
    assert.equal(row.status, "COLLECTED");
    let l = await ledger(f.id);
    assert.equal(l.by("PLATFORM_REVENUE"), -f.platformFeeMinor, "fee recognised on collection");
    assert.equal(l.by("PROVIDER_FEES"), n(15000), "Paystack's fee recorded as Kintovo's cost");
    assert.equal(l.total, n(0), "balanced");
    const count = l.count;
    assert.equal((await paystackWebhook("charge.success", { reference: attempt.reference, status: "success", amount: 1 })).outcome, "DUPLICATE");
    assert.equal((await paystackWebhook("charge.pending", { reference: attempt.reference, status: "ongoing" })).outcome, "PROCESSED", "an older event arriving late");
    l = await ledger(f.id);
    assert.equal(l.count, count, "no duplicate ledger entries");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).status, "COLLECTED");
  });

  test("invalid webhook signatures are rejected and not stored", async () => {
    const before = await db.providerEvent.count({ where: { provider: "PAYSTACK" } });
    assert.equal((await paystackWebhook("charge.success", { reference: "x" }, "0".repeat(128))).status, 401);
    assert.equal((await paystackWebhook("charge.success", { reference: "x" }, "not-hex")).status, 401);
    assert.equal(await db.providerEvent.count({ where: { provider: "PAYSTACK" } }), before);
  });

  test("failed and pending payments: pending changes nothing; failure allows a new attempt", async () => {
    const f = await dueFunding(30000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.setStatus(s.reference, "ongoing");
    assert.equal((await collections.syncPaymentAttempt(s.attemptId)).outcome, "PENDING");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).status, "PAYMENT_INITIATED");
    paystack.setStatus(s.reference, "failed");
    assert.equal((await collections.syncPaymentAttempt(s.attemptId)).outcome, "FAILED");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).status, "PAYMENT_FAILED");
    paystack.setStatus(s.reference, "ongoing");
    await assert.rejects(collections.initiateCollection(f.id, await ownerActor()), /still being checked/);
    assert.equal(await db.paymentAttempt.count({ where: { fundingId: f.id } }), 1);
    paystack.setStatus(s.reference, "failed");
    const retry = await collections.initiateCollection(f.id, await ownerActor());
    assert.notEqual(retry.reference, s.reference, "a fresh reference for the new attempt");
    paystack.pay(retry.reference);
    assert.equal((await collections.syncPaymentAttempt(retry.attemptId)).fundingStatus, "COLLECTED");
  });

  test("provider downtime: nothing is lost; the same attempt completes when Paystack is back", async () => {
    const f = await dueFunding(25000);
    paystack.down = true;
    await assert.rejects(collections.initiateCollection(f.id, await ownerActor()), /unavailable/);
    const open = await db.paymentAttempt.findFirstOrThrow({ where: { fundingId: f.id } });
    assert.equal(open.status, "CREATED");
    await assert.rejects(collections.syncPaymentAttempt(open.id), /unavailable|returned 503/);
    paystack.down = false;
    const resumed = await collections.initiateCollection(f.id, await ownerActor());
    assert.equal(resumed.reference, open.reference);
    assert.ok(resumed.authorizationUrl);
  });

  test("an open checkout cannot be reused while held or when the payment model changes", async () => {
    const f = await dueFunding(40000);
    const actor = await ownerActor();
    const s = await collections.initiateCollection(f.id, actor);
    await db.milestoneFunding.update({ where: { id: f.id }, data: { holdReason: "REVIEW" } });
    await assert.rejects(collections.initiateCollection(f.id, actor), /on hold/);
    await db.milestoneFunding.update({ where: { id: f.id }, data: { holdReason: null } });
    await setSetting("payment_model", { model: "WALLET" });
    try {
      await assert.rejects(collections.initiateCollection(f.id, actor), /Direct payment is unavailable/);
      paystack.pay(s.reference);
      assert.equal((await collections.syncPaymentAttempt(s.attemptId)).outcome, "SUCCEEDED", "existing receipts still reconcile");
    } finally {
      await setSetting("payment_model", { model: "PAY_AFTER_APPROVAL" });
    }
  });

  test("a missing split recipient is quarantined once, including concurrent verification and later success", async () => {
    const f = await dueFunding(40000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    const recipient = paystack.txns.get(s.reference)!.subaccount;
    paystack.pay(s.reference, { subaccount: null });
    const verify = () => collections.syncPaymentAttempt(s.attemptId);
    const results = await Promise.all([verify(), verify()]);
    assert.deepEqual(results.map(r => r.outcome), ["MISMATCH", "MISMATCH"]);
    paystack.pay(s.reference, { subaccount: recipient });
    assert.equal((await verify()).outcome, "MISMATCH");
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } });
    assert.equal(row.status, "PAYMENT_INITIATED");
    assert.equal(row.holdReason, "PROVIDER_AMOUNT_MISMATCH");
    assert.equal((await ledger(f.id)).by("SUSPENSE"), -f.totalDueMinor);
    assert.equal(await db.auditLog.count({ where: { entityId: s.attemptId, action: "PAYMENT_PROVIDER_MISMATCH" } }), 1);
  });

  test("foreign currency cannot be booked as naira and a reversal cannot reopen as success", async () => {
    const f = await dueFunding(40000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference, { currency: "USD" });
    assert.equal((await collections.syncPaymentAttempt(s.attemptId)).outcome, "MISMATCH");
    assert.equal((await ledger(f.id)).by("SUSPENSE"), n(0));

    const other = await dueFunding(40000);
    const r = await collections.initiateCollection(other.id, await ownerActor());
    paystack.setStatus(r.reference, "reversed");
    assert.equal((await collections.syncPaymentAttempt(r.attemptId)).outcome, "REVERSED");
    paystack.pay(r.reference);
    assert.equal((await collections.syncPaymentAttempt(r.attemptId)).outcome, "REVERSED");
    await assert.rejects(collections.initiateCollection(other.id, await ownerActor()), /on hold/);
  });

  test("a different transaction reference cannot confirm a checkout", async () => {
    const f = await dueFunding(40000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference, { reference: "OTHER" });
    await assert.rejects(collections.syncPaymentAttempt(s.attemptId), /different payment reference/);
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).status, "PAYMENT_INITIATED");
    paystack.pay(s.reference, { reference: s.reference });
    assert.equal((await collections.syncPaymentAttempt(s.attemptId)).outcome, "SUCCEEDED");
  });

  test("amount mismatch is held for review and parked in suspense", async () => {
    const f = await dueFunding(40000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference, { amount: 100 });
    assert.equal((await collections.syncPaymentAttempt(s.attemptId)).outcome, "MISMATCH");
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } });
    assert.equal(row.holdReason, "PROVIDER_AMOUNT_MISMATCH");
    assert.equal(row.status, "PAYMENT_INITIATED", "not treated as collected");
    assert.equal((await ledger(f.id)).by("SUSPENSE"), -n(100));
  });

  test("refunds: partial then the rest; duplicate requests refused; uncertain outcome found before resending; ledger balanced", async () => {
    const f = await dueFunding(100000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference);
    await collections.syncPaymentAttempt(s.attemptId);
    const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { id: s.attemptId } });
    const posts = paystack.refundPosts;
    const partial = await collections.requestCollectionRefund(f.id, { idempotencyKey: `${run}-r1`, actorId: owner, reason: "Part of the scope was dropped.", amountMinor: n(2700000) });
    const same = await collections.requestCollectionRefund(f.id, { idempotencyKey: `${run}-r1`, actorId: owner, reason: "Part of the scope was dropped.", amountMinor: n(2700000) });
    assert.equal(same.id, partial.id, "the same request returns the same refund");
    const reused = { idempotencyKey: `${run}-r1`, actorId: owner, reason: "Conflicting request" };
    await assert.rejects(collections.requestCollectionRefund(f.id, { ...reused, amountMinor: n(1) }), /different request/);
    await assert.rejects(collections.requestCollectionRefund("different-funding", reused), /different request/);
    await assert.rejects(collections.refundDuplicatePayment("different-attempt", reused), /different request/);
    assert.equal(paystack.refundPosts - posts, 1, "Paystack was asked once");
    await assert.rejects(collections.requestCollectionRefund(f.id, { idempotencyKey: `${run}-r-too-much`, actorId: owner, reason: "x", amountMinor: attempt.amountMinor }), /must be more than zero/);
    const remote = paystack.refunds.find((r) => r.transaction_reference === attempt.reference)!;
    remote.status = "processed";
    const prior = remote.amount;
    remote.amount += 1;
    assert.equal(await collections.syncRefund(partial.id), "NEEDS_ATTENTION");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).refundedMinor, n(0));
    await assert.rejects(collections.confirmProfessionalSettlement(f.id, admin, "SETTLE-PENDING"), /refund/);
    remote.amount = prior;
    assert.equal((await paystackWebhook("refund.processed", { id: remote.id, transaction_reference: attempt.reference, status: "processed" })).outcome, "PROCESSED");
    assert.equal((await db.paymentRefund.findUniqueOrThrow({ where: { id: partial.id } })).status, "PROCESSED");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).status, "COLLECTED", "a partial refund leaves it collected");
    let l = await ledger(f.id);
    assert.equal(l.total, n(0));
    const feeBack = l.by("PLATFORM_REVENUE") + f.platformFeeMinor;
    assert.ok(feeBack > n(0) && feeBack < f.platformFeeMinor, "fee reversed pro rata");
    // The rest: Paystack creates the refund but the response is lost (503).
    paystack.refundThenFail = true;
    const rest = await collections.requestCollectionRefund(f.id, { idempotencyKey: `${run}-r2`, actorId: owner, reason: "Project cancelled." });
    assert.equal(rest.status, "UNCERTAIN");
    const postsBefore = paystack.refundPosts;
    assert.equal(await collections.submitRefund(rest.id), "PENDING", "found in Paystack's list and adopted");
    assert.equal(paystack.refundPosts, postsBefore, "not sent a second time");
    paystack.refunds.find((r) => r.transaction_reference === attempt.reference && r.id !== remote.id)!.status = "processed";
    assert.equal(await collections.syncRefund(rest.id), "PROCESSED");
    const final = await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } });
    assert.equal(final.status, "REFUNDED", "refunded in full across two refunds");
    l = await ledger(f.id);
    assert.equal(l.by("PLATFORM_REVENUE"), n(0), "all fee reversed after a full refund");
    assert.equal(l.total, n(0));
    assert.equal(await collections.syncRefund(rest.id), "PROCESSED", "replays change nothing");
    assert.equal((await ledger(f.id)).count, l.count);
  });

  test("reconciliation reports processor records that differ from Kintovo's", async () => {
    const f = await dueFunding(35000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference); // paid at Paystack, not yet synced locally → status mismatch
    paystack.txns.set(`KNTV-PAY-${run}-ghost-1`, { reference: `KNTV-PAY-${run}-ghost-1`, status: "success", amount: 5000, currency: "NGN", subaccount: null, fees: 0, id: 99999 });
    const report = await collections.reconcileCollections({ from: started, to: new Date(Date.now() + 60_000) });
    const kinds = report.issues.map((i) => `${i.kind}:${i.reference}`);
    assert.ok(kinds.includes(`PAYMENT_STATUS_MISMATCH:${s.reference}`));
    assert.ok(kinds.includes(`PAYMENT_MISSING_LOCALLY:KNTV-PAY-${run}-ghost-1`));
    paystack.txns.delete(`KNTV-PAY-${run}-ghost-1`);
  });

  // ---------------------------------------------------------------- Production guard

  // ---------------------------------------------------------------- Audit fixes (docs/finance/26)

  test("C1: pay-after-approval fundings never use the escrow mock and carry a disclosed processing charge", async () => {
    const { processorFee, DEFAULT_PROCESSOR_FEE } = await import("./finance/processor-fees");
    const f = await dueFunding(50000);
    assert.equal(f.provider, "PROCESSOR");
    assert.ok(f.businessChargesMinor > n(0), "the business pays the processing charge");
    assert.equal(f.totalDueMinor, f.milestoneAmountMinor + f.platformFeeMinor + f.vatMinor + f.businessChargesMinor);
    assert.ok(f.totalDueMinor - f.milestoneAmountMinor >= processorFee(f.totalDueMinor, DEFAULT_PROCESSOR_FEE), "Kintovo's share covers the processor fee");
  });

  test("C2: a refund is sent once even when callers race; an unconfirmed refund is never re-sent and goes to Finance", async () => {
    const f = await dueFunding(80000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference);
    await collections.syncPaymentAttempt(s.attemptId);
    const raced = await db.paymentRefund.create({ data: { attemptId: s.attemptId, idempotencyKey: `${run}-race`, assetCode: "NGN", amountMinor: n(100000), status: "REQUESTED", reason: "race test" } });
    const posts = paystack.refundPosts;
    await Promise.all([collections.submitRefund(raced.id), collections.submitRefund(raced.id), collections.syncRefund(raced.id)]);
    assert.equal(paystack.refundPosts - posts, 1, "sent exactly once");
    paystack.refundThenFail = true;
    paystack.hideRefunds = true;
    const lost = await collections.requestCollectionRefund(f.id, { idempotencyKey: `${run}-lost`, actorId: admin, reason: "Lost response test", amountMinor: n(50000) });
    assert.equal(lost.status, "UNCERTAIN");
    const posts2 = paystack.refundPosts;
    assert.equal(await collections.submitRefund(lost.id), "UNCERTAIN", "still looking during the grace period");
    assert.equal(await collections.submitRefund(lost.id, new Date(Date.now() + 31 * 60 * 1000)), "NEEDS_ATTENTION", "handed to Finance");
    assert.equal(await collections.syncRefund(lost.id), "NEEDS_ATTENTION");
    assert.equal(paystack.refundPosts, posts2, "never re-sent");
    paystack.hideRefunds = false;
    const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { id: s.attemptId } });
    const remote = paystack.refunds.find((r) => r.transaction_reference === attempt.reference && r.amount === 50000)!;
    remote.status = "processed";
    assert.equal(await collections.resolveUnconfirmedRefund(lost.id, admin, { providerRefundId: String(remote.id) }), "PROCESSED");
    assert.equal((await ledger(f.id)).total, n(0));
  });

  test("H1: a late success is caught before a new attempt; a second payment is held, parked and refunded", async () => {
    const later = (h: number) => new Date(Date.now() + h * 3600_000);
    const a = await dueFunding(20000);
    const a1 = await collections.initiateCollection(a.id, await ownerActor());
    assert.equal((await collections.syncPaymentAttempt(a1.attemptId, { now: later(2) })).outcome, "ABANDONED");
    paystack.pay(a1.reference); // the business finished the old checkout late
    await assert.rejects(collections.initiateCollection(a.id, await ownerActor()), /already paid/);
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: a.id } })).status, "COLLECTED");

    const b = await dueFunding(30000);
    const b1 = await collections.initiateCollection(b.id, await ownerActor());
    await collections.syncPaymentAttempt(b1.attemptId, { now: later(2) });
    const b2 = await collections.initiateCollection(b.id, await ownerActor());
    paystack.pay(b2.reference);
    assert.equal((await collections.syncPaymentAttempt(b2.attemptId)).outcome, "SUCCEEDED");
    paystack.pay(b1.reference); // the old checkout is paid after the new one: a duplicate
    assert.equal((await collections.syncPaymentAttempt(b1.attemptId)).outcome, "DUPLICATE");
    const held = await db.milestoneFunding.findUniqueOrThrow({ where: { id: b.id } });
    assert.equal(held.holdReason, "DUPLICATE_PAYMENT");
    let l = await ledger(b.id);
    assert.equal(l.by("DUPLICATE_PAYMENTS_OWED"), -b.totalDueMinor, "the duplicate is parked, not revenue");
    assert.equal(l.by("PLATFORM_REVENUE"), -b.platformFeeMinor, "the fee is recognised once");
    const refund = await collections.refundDuplicatePayment(b1.attemptId, { idempotencyKey: `${run}-dup`, actorId: admin, reason: "Duplicate payment test" });
    paystack.refunds.find((r) => r.id === Number(refund.providerRefundId))!.status = "processed";
    assert.equal(await collections.syncRefund(refund.id), "PROCESSED");
    l = await ledger(b.id);
    assert.equal(l.by("DUPLICATE_PAYMENTS_OWED"), n(0));
    assert.equal(l.total, n(0));
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: b.id } })).holdReason, null, "hold released once refunded");
  });

  test("H2: Kintovo's share must cover the processor fee, and a larger fee is held for Finance", async () => {
    const f = await dueFunding(40000);
    await setSetting("processor_fee_estimate", { bps: 1000, flatMinor: 0, flatWaivedBelowMinor: null, capMinor: null });
    await assert.rejects(collections.initiateCollection(f.id, await ownerActor()), /can't be split safely/);
    await db.platformSetting.deleteMany({ where: { key: "processor_fee_estimate" } });
    const s = await collections.initiateCollection(f.id, await ownerActor());
    const attempt = await db.paymentAttempt.findUniqueOrThrow({ where: { id: s.attemptId } });
    paystack.pay(s.reference, { fees: Number(attempt.platformShareMinor) + 1 });
    await collections.syncPaymentAttempt(s.attemptId);
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).holdReason, "PROCESSOR_FEE_EXCEEDS_SHARE");
  });

  test("a signed Paystack dispute holds the linked payment without a chargeback posting", async () => {
    const f = await dueFunding(15000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference);
    await collections.syncPaymentAttempt(s.attemptId);
    const before = await ledger(f.id);
    const event = { reference: "dispute-id", transaction: { reference: s.reference } };
    await paystackWebhook("charge.dispute.create", event);
    await paystackWebhook("charge.dispute.create", event);
    await paystackWebhook("charge.dispute.resolve", event);
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).holdReason, "PAYSTACK_DISPUTE");
    await assert.rejects(collections.confirmProfessionalSettlement(f.id, admin, "SETTLE-HOLD"), /on hold/);
    await assert.rejects(collections.requestCollectionRefund(f.id, { actorId: admin, reason: "Dispute", idempotencyKey: `${run}-held` }), /hold/);
    const result = await collections.reconcileCollections({ from: started, to: new Date(Date.now() + 60_000) });
    assert.ok(result.issues.some(i => i.kind === "PAYSTACK_DISPUTE" && i.reference === f.reference));
    assert.equal((await ledger(f.id)).count, before.count);
  });

  test("H3: collected isn't paid out until Finance confirms the settlement; reconciliation flags unconfirmed ones", async () => {
    const f = await dueFunding(15000);
    const s = await collections.initiateCollection(f.id, await ownerActor());
    paystack.pay(s.reference);
    await collections.syncPaymentAttempt(s.attemptId);
    const later = new Date(Date.now() + 4 * 86_400_000);
    const flagged = await collections.reconcileCollections({ from: started, to: later }, later);
    assert.ok(flagged.issues.some((i) => i.kind === "SETTLEMENT_UNCONFIRMED" && i.reference === f.reference));
    const paidOut = await collections.confirmProfessionalSettlement(f.id, admin, "SETTLE-TEST-1");
    assert.equal(paidOut.status, "PAID_TO_PROFESSIONAL");
    await assert.rejects(collections.requestCollectionRefund(f.id, { actorId: admin, reason: "After settlement", idempotencyKey: `${run}-late` }), /recovery/);
    assert.equal(paidOut.releasedMinor, f.milestoneAmountMinor);
    const after = await collections.reconcileCollections({ from: started, to: later }, later);
    assert.ok(!after.issues.some((i) => i.kind === "SETTLEMENT_UNCONFIRMED" && i.reference === f.reference));
  });

  test("H4: the default policy needs a face match; one ID can't verify two accounts; payouts compare with the verified ID name", async () => {
    await db.platformSetting.deleteMany({ where: { key: "kyc_policy" } });
    const femi = await newUser("Femi Adeyemi");
    prembly.person = { firstName: "Femi", lastName: "Adeyemi", middleName: "" };
    await kyc.submitIndividualIdentity(femi.id, { idType: "BVN", idNumber: "22222222231" });
    prembly.person = { firstName: "Ada", lastName: "Okafor", middleName: "Lovelace" };
    const fv = await verificationOf(femi.id);
    prembly.sessions.set(`sess_${run}_femi`, { verification_status: "VERIFIED", confidence_score: 0.97, user_ref: fv.id });
    const live = await kyc.applyLivenessSession(`sess_${run}_femi`, fv.id);
    assert.deepEqual([live.status, live.reasonCode], ["REQUIRES_REVIEW", "FACE_MATCH_REQUIRED"]);
    await setSetting("kyc_policy", { requireFaceMatch: false });

    const twin = await newUser("Ada Lovelace Okafor");
    const calls = prembly.calls;
    const reused = await kyc.submitIndividualIdentity(twin.id, { idType: "BVN", idNumber: TEST_BVN });
    assert.deepEqual([reused.status, reused.reasonCode], ["REQUIRES_REVIEW", "ID_ALREADY_USED"]);
    assert.equal(prembly.calls, calls, "answered without a billed provider call");

    const { registerPayoutAccount } = await import("./finance/payout-accounts");
    await db.user.update({ where: { id: pro }, data: { name: "Mallam Impostor Person" } });
    paystack.accountName = "MALLAM IMPOSTOR PERSON";
    const impostor = await registerPayoutAccount(pro, { bankCode: "058", accountNumber: "0987654321" });
    assert.equal(impostor.status, "REQUIRES_REVIEW", "a renamed profile doesn't change the verified name");
    await db.user.update({ where: { id: pro }, data: { name: "Ada Lovelace Okafor" } });
    paystack.accountName = "OKAFOR ADA LOVELACE";
  });

  test("H6: bank-account lookups are limited per person per day", async () => {
    const { registerPayoutAccount, PAYOUT_LOOKUPS_PER_DAY } = await import("./finance/payout-accounts");
    const user = await newUser("Kemi Lawal");
    await db.financialVerification.create({ data: { userId: user.id, kind: "INDIVIDUAL_KYC", status: "VERIFIED", environment: "SANDBOX", verifiedAt: new Date(), verifiedNameTokens: kyc.nameTokenHashes("Kemi Lawal") } });
    for (let i = 0; i < PAYOUT_LOOKUPS_PER_DAY; i++) await registerPayoutAccount(user.id, { bankCode: "058", accountNumber: `010000000${i}` });
    await assert.rejects(registerPayoutAccount(user.id, { bankCode: "058", accountNumber: "0100000009" }), /Too many/);
    const rows = await db.payoutAccount.findMany({ where: { userId: user.id } });
    assert.ok(rows.every((r) => r.accountName === ""), "no third-party names kept");
  });

  test("M16: Finance or Admin decide a payout account whose name didn't match", async () => {
    const { registerPayoutAccount, reviewPayoutAccount, payoutAccountsAwaitingReview } = await import("./finance/payout-accounts");
    const person = await newUser("Tunde Bakare");
    await db.financialVerification.create({ data: { userId: person.id, kind: "INDIVIDUAL_KYC", status: "VERIFIED", environment: "SANDBOX", verifiedAt: new Date(), verifiedNameTokens: kyc.nameTokenHashes("Tunde Bakare") } });
    paystack.accountName = "TUNDE BAKARE";
    const first = await registerPayoutAccount(person.id, { bankCode: "058", accountNumber: "0200000001" });
    assert.equal(first.status, "ACTIVE");
    paystack.accountName = "SANDBOX SAMPLE NAME";
    const mismatch = await registerPayoutAccount(person.id, { bankCode: "058", accountNumber: "0200000002" });
    assert.equal(mismatch.status, "REQUIRES_REVIEW");
    assert.equal(mismatch.accountName, "", "still no third-party name kept");
    assert.ok(mismatch.subaccountCode?.startsWith("ACCT_"), "subaccount registered under a neutral name, unused until approved");
    assert.ok((await payoutAccountsAwaitingReview()).some((a) => a.id === mismatch.id), "in the review queue");

    const finance = await newUser("Fola Finance", { platformRole: "FINANCE" });
    const plain = await newUser("Not Staff");
    await assert.rejects(reviewPayoutAccount(mismatch.id, plain.id, "APPROVE", "Bank statement checked"), /Only Finance/);
    await assert.rejects(reviewPayoutAccount(mismatch.id, finance.id, "APPROVE", "ok"), /short reason/);
    const own = await db.payoutAccount.create({ data: { userId: finance.id, provider: "PAYSTACK", environment: "SANDBOX", bankCode: "058", accountLast4: "0003", accountName: "", nameMatched: false, status: "REQUIRES_REVIEW" } });
    await assert.rejects(reviewPayoutAccount(own.id, finance.id, "APPROVE", "My own account, trust me"), /your own/);

    const approved = await reviewPayoutAccount(mismatch.id, finance.id, "APPROVE", "Sandbox sample name; bank statement checked");
    assert.equal(approved.status, "ACTIVE");
    assert.ok(approved.verifiedAt);
    assert.equal((await db.payoutAccount.findUniqueOrThrow({ where: { id: first.id } })).status, "DISABLED", "replaces the previous active account");
    const v = await db.financialVerification.findUniqueOrThrow({ where: { userId_kind: { userId: person.id, kind: "INDIVIDUAL_KYC" } } });
    assert.equal(v.bankAccountReference, mismatch.id);
    assert.ok(v.bankAccountVerifiedAt);
    await assert.rejects(reviewPayoutAccount(mismatch.id, admin, "REJECT", "Second opinion here"), /no longer awaiting review/);
    const log = await db.auditLog.findFirst({ where: { entityId: mismatch.id, action: "PAYOUT_ACCOUNT_REVIEW_DECISION" } });
    assert.equal((log?.metadata as Record<string, unknown>).decision, "APPROVE");

    const rejected = await reviewPayoutAccount(own.id, admin, "REJECT", "No evidence the account is theirs");
    assert.equal(rejected.status, "DISABLED");
    assert.ok(rejected.disabledAt);

    await db.financialVerification.update({ where: { id: v.id }, data: { status: "RESTRICTED" } });
    paystack.accountName = "SOMEONE ELSE";
    const late = await db.payoutAccount.create({ data: { userId: person.id, provider: "PAYSTACK", environment: "SANDBOX", bankCode: "058", accountLast4: "0004", accountName: "", nameMatched: false, status: "REQUIRES_REVIEW" } });
    await assert.rejects(reviewPayoutAccount(late.id, admin, "APPROVE", "Bank statement checked"), /no longer allows bank changes/);
    paystack.accountName = "OKAFOR ADA LOVELACE";
  });

  test("H7: reconciliation reads every page and doesn't report records just outside the window as missing", async () => {
    for (let i = 0; i < 120; i++) paystack.txns.set(`OTHER-${run}-${i}`, { reference: `OTHER-${run}-${i}`, status: "success", amount: 1000, currency: "NGN", subaccount: null, fees: 0, id: 500000 + i });
    const { paystackSandbox } = await import("./finance/paystack");
    const listed = await paystackSandbox().listTransactions({ from: started, to: new Date() });
    assert.equal(listed.length, paystack.txns.size, "all pages read (the fake honours per_page only)");
    const future = new Date(Date.now() + 60_000);
    const report = await collections.reconcileCollections({ from: future, to: new Date(future.getTime() + 60_000) });
    const knownRefs = new Set((await db.paymentAttempt.findMany({ where: { fundingId: { in: ids.fundings } }, select: { reference: true } })).map((a) => a.reference));
    assert.ok(!report.issues.some((i) => i.kind === "PAYMENT_MISSING_LOCALLY" && knownRefs.has(i.reference)), "payments outside the window are looked up, not reported missing");
    for (let i = 0; i < 120; i++) paystack.txns.delete(`OTHER-${run}-${i}`);
  });

  test("H5: renaming a verified business sends it back to review", async () => {
    await db.$transaction((tx) => kyc.onOrganisationRenamed(tx, org, owner));
    const v = await db.financialVerification.findUniqueOrThrow({ where: { organisationId_kind: { organisationId: org, kind: "BUSINESS_KYB" } } });
    assert.deepEqual([v.status, v.reasonCode], ["REQUIRES_REVIEW", "NAME_CHANGED_AFTER_VERIFICATION"]);
  });

  test("sandbox can never act in production: clients, webhooks and permissions all refuse", async () => {
    const { PaystackSandbox } = await import("./finance/paystack");
    const { PremblySandbox } = await import("./finance/prembly");
    const { financialPermission } = await import("./finance/verification");
    assert.throws(() => new PaystackSandbox({ ...process.env, PAYSTACK_SECRET_KEY: "sk_live_abc" }), /LIVE key/);
    assert.throws(() => new PremblySandbox({ ...process.env, PREMBLY_SECRET_KEY: "live_sk_abc" }), /LIVE key/);
    assert.throws(() => new PaystackSandbox({ ...process.env, PAYSTACK_SANDBOX_ENABLED: "false" }), /not enabled/);
    const verified = await verificationOf(pro);
    assert.equal(financialPermission("RECEIVE_RELEASE", verified, new Date(), false), "ALLOWED", "usable in the sandbox");
    assert.equal(financialPermission("RECEIVE_RELEASE", verified, new Date(), true), "DENIED", "a SANDBOX result is NOT_STARTED in production");
    const f = await dueFunding(10000);
    process.env.VERCEL_ENV = "production";
    try {
      assert.throws(() => new PaystackSandbox(process.env), /disabled in production/);
      assert.throws(() => new PremblySandbox(process.env), /disabled in production/);
      const { POST: paystackRoute } = await import("../../app/api/webhooks/paystack/route");
      const { POST: premblyRoute } = await import("../../app/api/webhooks/prembly/route");
      assert.equal((await paystackRoute(new Request("https://x.test/api/webhooks/paystack", { method: "POST", body: "{}" }))).status, 404);
      assert.equal((await premblyRoute(new Request("https://x.test/api/webhooks/prembly", { method: "POST", body: "{}" }))).status, 404);
      await assert.rejects(collections.initiateCollection(f.id, await ownerActor()), /verification|refused in production|disabled in production/);
      assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: f.id } })).status, "DUE", "nothing changed");
    } finally {
      delete process.env.VERCEL_ENV;
    }
  });

  test("no request left the process", () => {
    assert.deepEqual(foreignCalls, []);
  });
});
