import "dotenv/config";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ASSETS, applyBpsHalfUp, assertPaymentAsset, divideHalfUp, formatMinor, parseMinor, prorateHalfUp, wholeToMinor } from "./finance/money";
import { calculateMilestoneCharge, parseFeeSetting, resolveFeeSnapshot } from "./finance/fees";
import { allowedNext, canStartFundedWork, canTransitionFunding, pathTo } from "./finance/funding-state";
import { effectiveStatus, financialPermission } from "./finance/verification";
import { feeShare, fundedEntries, settlementEntries, suspenseEntries } from "./finance/funding-ledger";
import { validateJournal } from "./ledger";
import { getEscrowProvider, MockEscrowProvider, ProviderNotApprovedError } from "./finance/escrow-provider";

/** Stage 5A financial foundation: pure rules (no database). */
const n = (value: number | string) => BigInt(value);

describe("money: exact minor units", () => {
  test("parses decimal strings exactly and refuses anything ambiguous", () => {
    assert.equal(parseMinor("1234.5", "NGN"), n(123450));
    assert.equal(parseMinor("0.01", "NGN"), n(1));
    assert.equal(parseMinor("200000", "NGN"), n(20000000));
    assert.equal(parseMinor("1.000001", "USDT"), n(1000001));
    for (const bad of ["1.005", "-1", "1e3", "1,000", "", " ", ".5", "0x10", "NaN"]) assert.throws(() => parseMinor(bad, "NGN"), /./, bad);
  });

  test("formats without floating point and round-trips", () => {
    assert.equal(formatMinor(n(123450), "NGN"), "1234.50");
    assert.equal(formatMinor(n(5), "NGN"), "0.05");
    assert.equal(formatMinor(n(-5), "NGN"), "-0.05");
    const huge = parseMinor("92233720368547758.07", "NGN");
    assert.equal(formatMinor(huge, "NGN"), "92233720368547758.07", "beyond Number precision");
  });

  test("whole-unit legacy amounts convert exactly", () => {
    assert.equal(wholeToMinor(250000, "NGN"), n(25000000));
    assert.throws(() => wholeToMinor(1.5, "NGN"));
  });

  test("half-up rounding", () => {
    assert.equal(divideHalfUp(n(5), n(10)), n(1));
    assert.equal(divideHalfUp(n(4), n(10)), n(0));
    assert.equal(divideHalfUp(n(15), n(10)), n(2));
    assert.equal(applyBpsHalfUp(n(1005), 500), n(50), "50.25 → 50");
    assert.equal(applyBpsHalfUp(n(1010), 500), n(51), "50.5 → 51");
    assert.equal(prorateHalfUp(n(100), n(1), n(3)), n(33));
    assert.equal(prorateHalfUp(n(100), n(2), n(3)), n(67));
    assert.throws(() => prorateHalfUp(n(100), n(4), n(3)));
  });

  test("registry: NGN is the only payment asset; USD, GBP and EUR are contract-only; USDT is neither", () => {
    assert.deepEqual(Object.values(ASSETS).filter((a) => a.payment).map((a) => a.code), ["NGN"]);
    assert.deepEqual(Object.values(ASSETS).filter((a) => a.contract).map((a) => a.code), ["NGN", "USD", "GBP", "EUR"]);
    for (const code of ["USD", "GBP", "EUR", "USDT"]) assert.throws(() => assertPaymentAsset(code), /not enabled for payments/);
    assert.throws(() => assertPaymentAsset("XYZ"), /Unknown asset/);
  });
});

describe("fees", () => {
  const rate = { bps: 800, minMinor: null, maxMinor: null };

  test("fee is added on top; the professional always receives the milestone amount", () => {
    const charge = calculateMilestoneCharge({ milestoneMinor: n(20000000), assetCode: "NGN", rate, vatBps: 750, businessCharges: [{ kind: "ESCROW_FEE", amountMinor: n(400000) }, { kind: "PAYOUT_FEE", amountMinor: n(5375) }] });
    assert.equal(charge.recipientMinor, n(20000000));
    assert.equal(charge.platformFeeMinor, n(1600000));
    assert.equal(charge.vatOnFeeMinor, n(120000));
    assert.equal(charge.businessChargesMinor, n(405375));
    assert.equal(charge.totalDueMinor, n(20000000 + 1600000 + 120000 + 405375));
  });

  test("fee basis excludes charges and VAT, and rounds half up", () => {
    const charge = calculateMilestoneCharge({ milestoneMinor: n(1010), assetCode: "NGN", rate: { bps: 500, minMinor: null, maxMinor: null }, businessCharges: [{ kind: "X", amountMinor: n(999999) }] });
    assert.equal(charge.platformFeeMinor, n(51));
  });

  test("minimum and maximum fees are supported (no production values are set)", () => {
    assert.equal(calculateMilestoneCharge({ milestoneMinor: n(100000), assetCode: "NGN", rate: { bps: 500, minMinor: n(50000), maxMinor: null } }).platformFeeMinor, n(50000));
    assert.equal(calculateMilestoneCharge({ milestoneMinor: n(100000000), assetCode: "NGN", rate: { bps: 500, minMinor: null, maxMinor: n(1000000) } }).platformFeeMinor, n(1000000));
    assert.throws(() => parseFeeSetting({ bps: 500, minMinor: 10, maxMinor: 5 }, "t"), /minimum fee is above/);
    assert.throws(() => parseFeeSetting({ bps: 10001 }, "t"));
    assert.throws(() => parseFeeSetting({ bps: 8.5 }, "t"));
    assert.deepEqual(parseFeeSetting({ bps: 800 }, "s"), { bps: 800, minMinor: null, maxMinor: null, source: "s" });
  });

  test("snapshot: unchanged milestones keep their rate; new or repriced ones take the current rate; no rate → no snapshot", () => {
    const current = { bps: 1000, minMinor: null, maxMinor: null, source: "now" };
    const previous = { amountMinor: n(20000000), assetCode: "NGN", bps: 800, minMinor: null, maxMinor: null, source: "then" };
    assert.equal(resolveFeeSnapshot({ current, previous, amountMinor: n(20000000), assetCode: "NGN" })?.bps, 800);
    assert.equal(resolveFeeSnapshot({ current, previous, amountMinor: n(20000000), assetCode: "NGN" })?.origin, "CARRIED_FORWARD");
    assert.equal(resolveFeeSnapshot({ current, previous, amountMinor: n(25000000), assetCode: "NGN" })?.bps, 1000);
    assert.equal(resolveFeeSnapshot({ current, previous: null, amountMinor: n(1), assetCode: "NGN" })?.origin, "CURRENT_RATE");
    assert.equal(resolveFeeSnapshot({ current: null, previous: null, amountMinor: n(1), assetCode: "NGN" }), null);
    assert.equal(resolveFeeSnapshot({ current: null, previous, amountMinor: n(20000000), assetCode: "NGN" })?.bps, 800, "carried forward even with no current rate");
  });
});

describe("funding state machine", () => {
  test("escrow path and the funded-work gate", () => {
    assert.equal(canTransitionFunding("THIRD_PARTY_ESCROW", "NOT_FUNDED", "FUNDING_REQUESTED"), true);
    assert.equal(canTransitionFunding("THIRD_PARTY_ESCROW", "NOT_FUNDED", "RELEASED"), false);
    assert.equal(canTransitionFunding("THIRD_PARTY_ESCROW", "FUNDING_REQUESTED", "RELEASE_REQUESTED"), false, "cannot release unfunded money");
    assert.equal(canTransitionFunding("THIRD_PARTY_ESCROW", "RELEASED", "REFUNDED"), false, "terminal");
    for (const status of ["NOT_FUNDED", "FUNDING_REQUESTED", "FUNDING_FAILED"] as const) assert.equal(canStartFundedWork({ model: "THIRD_PARTY_ESCROW", status }).allowed, false, status);
    for (const status of ["FUNDED_IN_ESCROW", "ON_HOLD_DISPUTE", "RELEASE_REQUESTED"] as const) assert.equal(canStartFundedWork({ model: "THIRD_PARTY_ESCROW", status }).allowed, true, status);
    assert.equal(canStartFundedWork(null).allowed, true, "no payment model active: not gated");
    assert.equal(canStartFundedWork({ model: "PAY_AFTER_APPROVAL", status: "NOT_FUNDED" }).allowed, true, "fallback model does not prefund");
  });

  test("fallback path", () => {
    assert.deepEqual(allowedNext("PAY_AFTER_APPROVAL", "NOT_FUNDED").sort(), ["CANCELLED", "DUE", "ON_HOLD_DISPUTE"]);
    assert.equal(canTransitionFunding("PAY_AFTER_APPROVAL", "COLLECTED", "PAID_TO_PROFESSIONAL"), true);
    assert.equal(canTransitionFunding("PAY_AFTER_APPROVAL", "NOT_FUNDED", "FUNDED_IN_ESCROW"), false);
  });

  test("out-of-order provider states resolve to a valid path", () => {
    assert.deepEqual(pathTo("THIRD_PARTY_ESCROW", "FUNDING_REQUESTED", "RELEASED"), ["FUNDED_IN_ESCROW", "RELEASE_REQUESTED", "RELEASED"]);
    assert.deepEqual(pathTo("THIRD_PARTY_ESCROW", "ON_HOLD_DISPUTE", "PARTIALLY_RELEASED"), ["SPLIT_REQUESTED", "PARTIALLY_RELEASED"]);
    assert.equal(pathTo("THIRD_PARTY_ESCROW", "RELEASED", "REFUNDED"), null);
    assert.deepEqual(pathTo("THIRD_PARTY_ESCROW", "RELEASED", "RELEASED"), []);
  });
});

describe("financial verification permissions", () => {
  const at = new Date("2026-12-03T12:00:00Z");
  test("only VERIFIED may fund; held states hold releases; missing record = NOT_STARTED", () => {
    assert.equal(financialPermission("FUND_MILESTONE", null), "DENIED");
    assert.equal(financialPermission("FUND_MILESTONE", { status: "VERIFIED" }), "ALLOWED");
    for (const status of ["PENDING", "REQUIRES_REVIEW", "RESTRICTED", "REJECTED", "EXPIRED", "NOT_STARTED"] as const) assert.equal(financialPermission("FUND_MILESTONE", { status }), "DENIED", status);
    assert.equal(financialPermission("RECEIVE_RELEASE", { status: "REQUIRES_REVIEW", bankAccountVerifiedAt: at }), "HELD");
    assert.equal(financialPermission("RECEIVE_RELEASE", { status: "RESTRICTED", bankAccountVerifiedAt: at }), "HELD");
    assert.equal(financialPermission("RECEIVE_RELEASE", { status: "REJECTED", bankAccountVerifiedAt: at }), "DENIED");
    assert.equal(financialPermission("START_FUNDED_WORK", { status: "REQUIRES_REVIEW" }), "ALLOWED", "can continue funded work");
    assert.equal(financialPermission("START_FUNDED_WORK", { status: "RESTRICTED" }), "DENIED");
  });

  test("releases need a verified bank account; expiry downgrades VERIFIED", () => {
    assert.equal(financialPermission("RECEIVE_RELEASE", { status: "VERIFIED" }, at), "HELD", "no verified bank account");
    assert.equal(financialPermission("RECEIVE_RELEASE", { status: "VERIFIED", bankAccountVerifiedAt: at }, at), "ALLOWED");
    assert.equal(effectiveStatus({ status: "VERIFIED", expiresAt: new Date("2026-12-01T00:00:00Z") }, at), "EXPIRED");
    assert.equal(financialPermission("FUND_MILESTONE", { status: "VERIFIED", expiresAt: new Date("2026-12-01T00:00:00Z") }, at), "DENIED");
    assert.equal(financialPermission("RECEIVE_RELEASE", { status: "EXPIRED", bankAccountVerifiedAt: at }, at), "ALLOWED", "an expired check still receives already-funded money");
  });
});

describe("funding ledger entries", () => {
  const facts = { id: "f1", assetCode: "NGN", milestoneAmountMinor: n(20000000), platformFeeMinor: n(1600000), vatMinor: n(120000) };
  const at = new Date();
  const all = (entries: ReturnType<typeof fundedEntries>) => { for (const entry of entries) validateJournal(entry); return entries; };
  const sum = (entries: ReturnType<typeof fundedEntries>, purpose: string) => entries.flatMap((e) => e.lines).filter((l) => l.purpose === purpose).reduce((s, l) => s + l.amountMinor, n(0));

  test("every entry balances per asset and has a stable key", () => {
    const entries = all([...fundedEntries(facts, at), ...settlementEntries(facts, facts.milestoneAmountMinor, at, "released"), ...suspenseEntries(facts, n(5), "e1", at)]);
    assert.equal(new Set(entries.map((e) => e.key)).size, entries.length);
  });

  test("fee is revenue only on release; a refund before release reverses it", () => {
    assert.equal(sum(fundedEntries(facts, at), "PLATFORM_REVENUE"), n(0));
    assert.equal(sum(all(settlementEntries(facts, facts.milestoneAmountMinor, at, "released")), "PLATFORM_REVENUE"), -n(1600000));
    const refund = all(settlementEntries(facts, n(0), at, "refunded"));
    assert.equal(sum(refund, "PLATFORM_REVENUE"), n(0));
    assert.equal(sum(refund, "COMMISSION_DEFERRED"), n(1600000), "deferred fee fully reversed");
  });

  test("a partial release recognises the fee pro rata", () => {
    const share = feeShare(facts, n(5000000));
    assert.equal(share.fee, n(400000));
    assert.equal(share.fee + share.feeReversed, facts.platformFeeMinor);
    const entries = all(settlementEntries(facts, n(5000000), at, "split"));
    assert.equal(sum(entries, "PLATFORM_REVENUE"), -n(400000));
    assert.equal(sum(entries, "VAT_PAYABLE"), -n(30000));
  });

  test("escrowed money is memorandum only: held and contra net to zero", () => {
    const entries = fundedEntries(facts, at);
    assert.equal(sum(entries, "ESCROW_HELD") + sum(entries, "ESCROW_HELD_CONTRA"), n(0));
  });
});

describe("no live provider in Stage 5A", () => {
  test("only the mock exists, and it refuses to run in production", () => {
    for (const name of ["PAYSTACK", "FLUTTERWAVE", "PAGA", "PAYLUK", "BUSHA"]) assert.throws(() => getEscrowProvider(name), ProviderNotApprovedError, name);
    const previous = process.env.VERCEL_ENV;
    process.env.VERCEL_ENV = "production";
    try {
      assert.throws(() => getEscrowProvider("MOCK"), ProviderNotApprovedError);
      assert.rejects(() => new MockEscrowProvider("s").createFunding({ reference: "r", assetCode: "NGN", securedMinor: n(1), chargesMinor: n(0), milestoneMinor: n(1) }), ProviderNotApprovedError);
    } finally {
      if (previous === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = previous;
    }
  });

  test("mock webhook signatures: valid, tampered, stale, missing", () => {
    const mock = new MockEscrowProvider("secret");
    const body = JSON.stringify({ eventId: "e1", type: "funding.updated", reference: "r" });
    const now = new Date("2026-12-03T12:00:00Z");
    const ts = Math.floor(now.getTime() / 1000);
    const headers = (value: string) => new Headers({ "x-mock-escrow-signature": value });
    assert.equal(mock.verifyWebhook(body, headers(mock.signWebhook(body, ts)), now), true);
    assert.equal(mock.verifyWebhook(`${body} `, headers(mock.signWebhook(body, ts)), now), false, "tampered");
    assert.equal(mock.verifyWebhook(body, headers(mock.signWebhook(body, ts - 301)), now), false, "stale (replay window)");
    assert.equal(mock.verifyWebhook(body, new Headers(), now), false, "missing");
    assert.equal(new MockEscrowProvider("").verifyWebhook(body, headers(mock.signWebhook(body, ts)), now), false, "no secret configured");
  });
});

describe("Stage 5B sandbox helpers (pure)", () => {
  test("name matching: order and case don't matter; one shared word is not enough", async () => {
    const { namesMatch, companyNamesMatch } = await import("./finance/names");
    assert.equal(namesMatch("Ada Lovelace Okafor", "OKAFOR ADA LOVELACE"), true);
    assert.equal(namesMatch("Ada Okafor", "ADA BELLO"), false);
    assert.equal(namesMatch("Ìfẹ́ Adé", "IFE ADE"), true, "accents ignored");
    assert.equal(namesMatch("", "ADA"), false);
    assert.equal(companyNamesMatch("Brightworks Studio Ltd", "BRIGHTWORKS STUDIO LIMITED"), true);
    assert.equal(companyNamesMatch("Brightworks Studio", "BRIGHTWORKS LIMITED"), false);
  });

  test("Prembly response codes map to safe outcomes", async () => {
    const { outcomeForCode } = await import("./finance/prembly");
    assert.equal(outcomeForCode("00").outcome, "PASSED");
    assert.equal(outcomeForCode("01").outcome, "NOT_FOUND");
    assert.equal(outcomeForCode("02").outcome, "UNAVAILABLE");
    assert.equal(outcomeForCode("04").outcome, "INSUFFICIENT_BALANCE");
    assert.equal(outcomeForCode("07").outcome, "BLOCKED");
    assert.equal(outcomeForCode("08").outcome, "REVIEW", "duplicate-prevention answers are never auto-approved");
    assert.equal(outcomeForCode("42").outcome, "REVIEW", "unknown codes fail safe");
  });

  test("Paystack webhook signature: exact HMAC-SHA512 of the raw body only", async () => {
    const { createHmac } = await import("node:crypto");
    const { PaystackSandbox } = await import("./finance/paystack");
    const client = new PaystackSandbox({ PAYSTACK_SANDBOX_ENABLED: "true", PAYSTACK_SECRET_KEY: "sk_test_pure" } as unknown as NodeJS.ProcessEnv);
    const body = JSON.stringify({ event: "charge.success", data: { reference: "KNTV-PAY-x-1" } });
    const sig = createHmac("sha512", "sk_test_pure").update(body).digest("hex");
    assert.equal(client.verifyWebhook(body, new Headers({ "x-paystack-signature": sig })), true);
    assert.equal(client.verifyWebhook(body + " ", new Headers({ "x-paystack-signature": sig })), false, "tampered body");
    assert.equal(client.verifyWebhook(body, new Headers()), false, "missing");
    assert.throws(() => new PaystackSandbox({ PAYSTACK_SANDBOX_ENABLED: "true", PAYSTACK_SECRET_KEY: "sk_live_x" } as unknown as NodeJS.ProcessEnv), /LIVE key/);
    const parsed = client.parseWebhook(body);
    assert.equal(parsed.kind, "charge");
    assert.equal(parsed.transactionReference, "KNTV-PAY-x-1");
  });
});

describe("Stage 5B sandbox screens (pure)", () => {
  test("sandbox features are off in production unless the production sandbox is on, and then only for named testers", async () => {
    const { sandboxFeatures, sandboxProviders, isSandboxTester } = await import("./finance/sandbox");
    const { sandboxCallsAllowed } = await import("./finance/escrow-provider");
    const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
    const on = { PAYSTACK_SANDBOX_ENABLED: "true", PREMBLY_SANDBOX_ENABLED: "true", PAYSTACK_SUBACCOUNTS_ENABLED: "true" };
    const all = { paystack: true, prembly: true, subaccounts: true, any: true }, none = { paystack: false, prembly: false, subaccounts: false, any: false };
    const tester = { email: "Tester@Kintovo.test" }, stranger = { email: "real.person@example.com" };
    assert.deepEqual(sandboxFeatures(stranger, env(on)), all, "outside production everyone may test");
    assert.deepEqual(sandboxFeatures(tester, env({ ...on, VERCEL_ENV: "production", SANDBOX_TESTER_EMAILS: "tester@kintovo.test" })), none, "production without the switch: off for everyone");
    assert.deepEqual(sandboxFeatures(tester, env({ ...on, NODE_ENV: "production" })), none);
    assert.equal(sandboxFeatures(null, env({})).any, false, "off unless switched on");
    const prod = env({ ...on, VERCEL_ENV: "production", KINTOVO_PRODUCTION_SANDBOX: "true", SANDBOX_TESTER_EMAILS: " tester@kintovo.test , second@kintovo.test" });
    assert.deepEqual(sandboxFeatures(tester, prod), all, "a named tester (case-insensitive) sees the sandbox");
    assert.deepEqual(sandboxFeatures(stranger, prod), none, "a real user never does");
    assert.deepEqual(sandboxFeatures(null, prod), none);
    assert.deepEqual(sandboxFeatures({ email: null }, prod), none);
    assert.deepEqual(sandboxProviders(prod), all, "jobs and webhooks run for the testers' records");
    assert.equal(sandboxCallsAllowed(prod), true);
    assert.equal(sandboxCallsAllowed(env({ ...on, VERCEL_ENV: "production" })), false);
    assert.equal(sandboxCallsAllowed(env({ KINTOVO_PRODUCTION_SANDBOX: "true", VERCEL_ENV: "preview" })), true, "the switch only matters in production");
    assert.equal(isSandboxTester(tester, env({ ...on, VERCEL_ENV: "production", KINTOVO_PRODUCTION_SANDBOX: "true" })), false, "no list: nobody");
  });

  test("production sandbox: SANDBOX verifications count only while the switch is on", async () => {
    const { effectiveStatus } = await import("./finance/verification");
    const sandboxResult = { status: "VERIFIED" as const, environment: "SANDBOX" as const };
    assert.equal(effectiveStatus(sandboxResult, new Date(), true), "NOT_STARTED", "strict production ignores sandbox results");
    assert.equal(effectiveStatus(sandboxResult, new Date(), false), "VERIFIED");
  });

  test("production sandbox: payment settings apply only when every party is a named tester", async () => {
    const { inSandboxPaymentScope } = await import("./finance/sandbox");
    const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
    const emails: Record<string, string> = { pro: "pro@kintovo.test", real: "real@example.com", owner: "owner@kintovo.test", member: "member@example.com" };
    const orgs: Record<string, string[]> = { testOrg: ["owner"], mixedOrg: ["owner", "member"], emptyOrg: [] };
    const reader = {
      user: { findUnique: async (a: { where: { id: string } }) => ({ email: emails[a.where.id] ?? null }) },
      organisationMembership: { findMany: async (a: { where: { organisationId: string } }) => (orgs[a.where.organisationId] ?? []).map((id) => ({ user: { email: emails[id] } })) },
    };
    const prod = env({ VERCEL_ENV: "production", KINTOVO_PRODUCTION_SANDBOX: "true", SANDBOX_TESTER_EMAILS: "pro@kintovo.test,owner@kintovo.test" });
    assert.equal(await inSandboxPaymentScope(reader, { organisationId: "testOrg", professionalUserId: "pro" }, prod), true);
    assert.equal(await inSandboxPaymentScope(reader, { organisationId: "testOrg", professionalUserId: "real" }, prod), false, "a real professional");
    assert.equal(await inSandboxPaymentScope(reader, { organisationId: "mixedOrg", professionalUserId: "pro" }, prod), false, "a business with a real member");
    assert.equal(await inSandboxPaymentScope(reader, { organisationId: "emptyOrg", professionalUserId: "pro" }, prod), false);
    assert.equal(await inSandboxPaymentScope(reader, { organisationId: "mixedOrg", professionalUserId: "real" }, env({ VERCEL_ENV: "preview" })), true, "outside production: unchanged");
    assert.equal(await inSandboxPaymentScope(reader, { organisationId: "mixedOrg", professionalUserId: "real" }, env({ VERCEL_ENV: "production" })), true, "production without the switch: the real settings apply as before");
  });

  test("naira amounts are shown exactly from kobo", async () => {
    const { formatNaira } = await import("./finance/sandbox");
    assert.equal(formatNaira(BigInt(21600000)), "NGN 216,000.00");
    assert.equal(formatNaira(BigInt(5)), "NGN 0.05");
    assert.equal(formatNaira(BigInt(-250050)), "-NGN 2,500.50");
  });
});

describe("Stage 5B audit fixes (pure)", () => {
  test("C1: Vercel's own environment decides production; Preview is a sandbox; elsewhere NODE_ENV=production fails safe", async () => {
    const { isProductionDeployment } = await import("./finance/escrow-provider");
    const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
    assert.equal(isProductionDeployment(env({ VERCEL_ENV: "production", NODE_ENV: "production" })), true);
    assert.equal(isProductionDeployment(env({ VERCEL_ENV: "production", KINTOVO_TEST_RUNTIME: "1", KINTOVO_ENVIRONMENT: "sandbox" })), true, "flags can't override Vercel production");
    assert.equal(isProductionDeployment(env({ VERCEL_ENV: "preview", NODE_ENV: "production" })), false, "Preview deployments can run the sandbox");
    assert.equal(isProductionDeployment(env({ NODE_ENV: "production" })), true, "a production build elsewhere is production by default");
    assert.equal(isProductionDeployment(env({ NODE_ENV: "production", KINTOVO_ENVIRONMENT: "sandbox" })), false);
    assert.equal(isProductionDeployment(env({ NODE_ENV: "development", KINTOVO_ENVIRONMENT: "production" })), true);
  });

  test("H2: the processing charge covers the processor's fee on the whole payment, rounded up", async () => {
    const { processorFee, processorChargeFor, DEFAULT_PROCESSOR_FEE } = await import("./finance/processor-fees");
    assert.equal(processorFee(BigInt(200_000), DEFAULT_PROCESSOR_FEE), BigInt(3_000), "NGN 100 waived under NGN 2,500");
    assert.equal(processorFee(BigInt(1_000_000), DEFAULT_PROCESSOR_FEE), BigInt(25_000));
    assert.equal(processorFee(BigInt(100_000_000), DEFAULT_PROCESSOR_FEE), BigInt(200_000), "capped at NGN 2,000");
    for (const base of [BigInt(500_000), BigInt(10_800_000), BigInt(50_000_000)]) {
      const charge = processorChargeFor(base, DEFAULT_PROCESSOR_FEE);
      assert.ok(charge >= processorFee(base + charge, DEFAULT_PROCESSOR_FEE), `covers the fee on ${base}`);
    }
  });
});
