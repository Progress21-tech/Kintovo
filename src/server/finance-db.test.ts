import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

/**
 * Stage 5A financial foundation against the database: exact-amount backfill trigger, fee
 * snapshots, funding lifecycle with the mock escrow provider, ledger balance, webhooks
 * (duplicate, out-of-order, forged), reconciliation, verification gates, the pay-after-approval
 * fallback, and proof that nothing reaches the network.
 */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `f5a_${randomUUID().slice(0, 8)}`;
const n = (value: number | string) => BigInt(value);

describe("Stage 5A financial foundation (database)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  let funding: typeof import("./finance/funding");
  let provider: import("./finance/escrow-provider").MockEscrowProvider;
  const ids = { users: [] as string[], org: "", project: "", profile: "", engagement: "", agreements: [] as string[], milestones: [] as string[], fundings: [] as string[], runs: [] as string[], refs: [] as string[] };
  const settingsBefore = new Map<string, unknown>();
  const SETTINGS = ["payment_model", "platform_fee", "vat_on_platform_fee"];
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  let owner = "";
  let professional = "";

  const setSetting = async (key: string, value: object) => db.platformSetting.upsert({ where: { key }, update: { value, updatedById: owner }, create: { key, value, updatedById: owner } });

  before(async () => {
    process.env.ESCROW_MOCK_WEBHOOK_SECRET = "stage5a-test-secret";
    delete process.env.PAGA_ENABLE_SANDBOX;
    // Any network request during these tests is a failure: Stage 5A must never call a provider.
    globalThis.fetch = (async () => { fetchCalls += 1; throw new Error("Network access is forbidden in Stage 5A tests."); }) as typeof fetch;
    ({ db } = await import("./db"));
    funding = await import("./finance/funding");
    provider = (await import("./finance/escrow-provider")).mockEscrowProvider();
    for (const key of SETTINGS) {
      const row = await db.platformSetting.findUnique({ where: { key } });
      settingsBefore.set(key, row ? row.value : undefined);
    }
    const [buyer, talent] = await Promise.all(["buyer", "talent"].map((name) => db.user.create({ data: { name, email: `${run}-${name}@example.test`, passwordHash: "x" } })));
    owner = buyer.id; professional = talent.id; ids.users = [buyer.id, talent.id];
    const org = await db.organisation.create({ data: { name: `${run} org`, memberships: { create: { userId: buyer.id, role: "OWNER", canApproveSpend: true } } } });
    ids.org = org.id;
    const project = await db.project.create({ data: { organisationId: org.id, createdById: buyer.id, title: `${run} project`, status: "ACTIVE" } });
    ids.project = project.id;
    const profile = await db.professionalProfile.create({ data: { userId: talent.id, categories: [], skills: [], languages: [] } });
    ids.profile = profile.id;
    const engagement = await db.engagement.create({ data: { projectId: project.id, professionalProfileId: profile.id, createdById: buyer.id, status: "ACTIVE" } });
    ids.engagement = engagement.id;
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    const journals = await db.journalEntry.findMany({ where: { sourceId: { in: ids.fundings } }, select: { id: true } });
    await db.journalEntry.deleteMany({ where: { id: { in: journals.map((j) => j.id) } } });
    await db.ledgerAccount.deleteMany({ where: { ownerType: "FUNDING", ownerId: { in: ids.fundings } } });
    await db.providerEvent.deleteMany({ where: { reference: { in: ids.refs } } });
    for (const id of ids.fundings) await db.outboxEvent.deleteMany({ where: { idempotencyKey: { endsWith: id } } });
    await db.reconciliationRun.deleteMany({ where: { id: { in: ids.runs } } });
    await db.milestoneFunding.deleteMany({ where: { id: { in: ids.fundings } } });
    await db.auditLog.deleteMany({ where: { entityId: { in: ids.fundings } } });
    await db.compensationObligation.deleteMany({ where: { milestoneId: { in: ids.milestones } } });
    await db.milestone.deleteMany({ where: { id: { in: ids.milestones } } });
    await db.agreement.deleteMany({ where: { id: { in: ids.agreements } } });
    await db.financialVerification.deleteMany({ where: { OR: [{ userId: { in: ids.users } }, { organisationId: ids.org }] } });
    await db.engagement.deleteMany({ where: { id: ids.engagement } });
    await db.professionalProfile.deleteMany({ where: { id: ids.profile } });
    await db.project.deleteMany({ where: { id: ids.project } });
    await db.organisationMembership.deleteMany({ where: { organisationId: ids.org } });
    await db.organisation.deleteMany({ where: { id: ids.org } });
    for (const key of SETTINGS) {
      const value = settingsBefore.get(key);
      if (value === undefined) await db.platformSetting.deleteMany({ where: { key } });
      else await db.platformSetting.update({ where: { key }, data: { value: value as object } });
    }
    await db.user.deleteMany({ where: { id: { in: ids.users } } });
  });

  /** A milestone of `naira` with an 8% snapshot (hypothetical test rate, not an approved rate). */
  async function newMilestone(naira: number, bps: number | null = 800) {
    const milestone = await db.milestone.create({ data: { projectId: ids.project, assignedProfileId: ids.profile, title: `${run} m${ids.milestones.length}`, amount: naira, currency: "NGN", platformFeeBps: bps, feeSnapshotSource: bps === null ? null : "CURRENT_RATE:test" } });
    ids.milestones.push(milestone.id);
    return milestone;
  }
  async function newFunding(naira: number) {
    const milestone = await newMilestone(naira);
    const created = await db.$transaction((tx) => funding.createFundingForMilestone(tx, milestone.id));
    assert.ok(created.funding, created.reason);
    ids.fundings.push(created.funding!.id);
    return { milestone, funding: created.funding! };
  }
  const held = (f: { milestoneAmountMinor: bigint; platformFeeMinor: bigint; vatMinor: bigint }) => f.milestoneAmountMinor + f.platformFeeMinor + f.vatMinor;
  async function postingsBy(fundingId: string) {
    const rows = await db.ledgerPosting.findMany({ where: { journalEntry: { sourceId: fundingId } }, include: { account: true } });
    const by = (purpose: string) => rows.filter((r) => r.account.purpose === purpose).reduce((s, r) => s + r.amountMinor, n(0));
    const total = rows.reduce((s, r) => s + r.amountMinor, n(0));
    return { by, total, count: rows.length };
  }
  async function deliver(eventId: string, reference: string, type = "funding.updated", timestamp?: number) {
    const { ingestProviderEvent } = await import("./finance/provider-events");
    const rawBody = JSON.stringify({ eventId: `${run}-${eventId}`, type, reference });
    ids.refs.push(reference);
    return ingestProviderEvent({ provider: "MOCK", rawBody, headers: new Headers({ "x-mock-escrow-signature": provider.signWebhook(rawBody, timestamp) }) });
  }
  async function processKey(key: string) {
    const { processOutbox } = await import("./outbox");
    return processOutbox({ onlyKey: key });
  }
  async function verifyAll() {
    await db.financialVerification.upsert({ where: { organisationId_kind: { organisationId: ids.org, kind: "BUSINESS_KYB" } }, update: { status: "VERIFIED" }, create: { kind: "BUSINESS_KYB", organisationId: ids.org, status: "VERIFIED", provider: "TEST", providerReference: `${run}-kyb`, verifiedAt: new Date() } });
    await db.financialVerification.upsert({ where: { userId_kind: { userId: professional, kind: "INDIVIDUAL_KYC" } }, update: { status: "VERIFIED", bankAccountVerifiedAt: new Date() }, create: { kind: "INDIVIDUAL_KYC", userId: professional, status: "VERIFIED", provider: "TEST", providerReference: `${run}-kyc`, verifiedAt: new Date(), bankAccountVerifiedAt: new Date() } });
  }
  async function fundAndConfirm(naira: number) {
    const created = await newFunding(naira);
    const requested = await funding.requestFunding(created.funding.id, owner);
    provider.simulatePayment(requested.providerReference!, held(requested));
    const result = await deliver(`${created.funding.id}-funded`, requested.providerReference!);
    assert.equal(result.status, 200);
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } });
    assert.equal(row.status, "FUNDED_IN_ESCROW");
    return { ...created, funding: row };
  }

  test("existing whole-unit amounts get exact minor units (backfill trigger), and unsupported currencies stay empty", async () => {
    const milestone = await newMilestone(250000);
    assert.equal((await db.milestone.findUniqueOrThrow({ where: { id: milestone.id } })).amountMinor, n(25000000));
    await db.milestone.update({ where: { id: milestone.id }, data: { amount: 260000 } });
    assert.equal((await db.milestone.findUniqueOrThrow({ where: { id: milestone.id } })).amountMinor, n(26000000), "kept in step on update");
    const odd = await db.milestone.create({ data: { projectId: ids.project, title: `${run} odd`, amount: 5, currency: "XYZ" } });
    ids.milestones.push(odd.id);
    assert.equal((await db.milestone.findUniqueOrThrow({ where: { id: odd.id } })).amountMinor, null, "no guessing for an unknown currency");
  });

  test("fee snapshot at acceptance: the current rate for a new version, the old rate for an unchanged amended milestone", async () => {
    const { snapshotAgreementFee } = await import("./finance/snapshots");
    await setSetting("platform_fee", { bps: 800 });
    const v1 = await db.agreement.create({ data: { engagementId: ids.engagement, version: 1, status: "PENDING_ACCEPTANCE", terms: { create: { scope: "s", deliverables: [], amount: 200000, currency: "NGN" } } } });
    ids.agreements.push(v1.id);
    const fields1 = await db.$transaction((tx) => snapshotAgreementFee(tx, v1.id));
    assert.equal(fields1?.platformFeeBps, 800);
    assert.equal((await db.agreementVersion.findUniqueOrThrow({ where: { agreementId: v1.id } })).platformFeeBps, 800, "stored on the agreement version");
    await db.agreement.update({ where: { id: v1.id }, data: { status: "ACTIVE" } });
    const m1 = await db.milestone.create({ data: { projectId: ids.project, assignedProfileId: ids.profile, sourceAgreementId: v1.id, title: "v1", amount: 200000, currency: "NGN", ...fields1 } });
    ids.milestones.push(m1.id);

    await setSetting("platform_fee", { bps: 1000 });
    const v2 = await db.agreement.create({ data: { engagementId: ids.engagement, version: 2, status: "PENDING_ACCEPTANCE", terms: { create: { scope: "s2", deliverables: [], amount: 200000, currency: "NGN" } } } });
    ids.agreements.push(v2.id);
    const fields2 = await db.$transaction((tx) => snapshotAgreementFee(tx, v2.id));
    assert.equal(fields2?.platformFeeBps, 800, "unchanged milestone keeps its rate");
    assert.match(fields2?.feeSnapshotSource ?? "", /^CARRIED_FORWARD/);

    const v3 = await db.agreement.create({ data: { engagementId: ids.engagement, version: 3, status: "PENDING_ACCEPTANCE", terms: { create: { scope: "s3", deliverables: [], amount: 250000, currency: "NGN" } } } });
    ids.agreements.push(v3.id);
    const fields3 = await db.$transaction((tx) => snapshotAgreementFee(tx, v3.id));
    assert.equal(fields3?.platformFeeBps, 1000, "repriced milestone takes the current rate");

    await db.platformSetting.deleteMany({ where: { key: "platform_fee" } });
    const v4 = await db.agreement.create({ data: { engagementId: ids.engagement, version: 4, status: "PENDING_ACCEPTANCE", terms: { create: { scope: "s4", deliverables: [], amount: 300000, currency: "NGN" } } } });
    ids.agreements.push(v4.id);
    assert.equal(await db.$transaction((tx) => snapshotAgreementFee(tx, v4.id)), null, "no approved rate configured → no snapshot, no fee");
  });

  test("no funding record without an active model, a payment currency and a fee snapshot", async () => {
    await db.platformSetting.deleteMany({ where: { key: "payment_model" } });
    const m = await newMilestone(1000);
    assert.equal((await db.$transaction((tx) => funding.createFundingForMilestone(tx, m.id))).funding, null);
    await setSetting("payment_model", { model: "THIRD_PARTY_ESCROW" });
    const noRate = await newMilestone(1000, null);
    assert.match((await db.$transaction((tx) => funding.createFundingForMilestone(tx, noRate.id))).reason ?? "", /No approved platform fee/);
    const usd = await db.milestone.create({ data: { projectId: ids.project, assignedProfileId: ids.profile, title: `${run} usd`, amount: 100, currency: "USD", platformFeeBps: 800 } });
    ids.milestones.push(usd.id);
    assert.match((await db.$transaction((tx) => funding.createFundingForMilestone(tx, usd.id))).reason ?? "", /NGN only/);
  });

  test("escrow lifecycle: KYB gate, funded-work gate, funding, release, fee recognised on release, balanced ledger", async () => {
    const { canStartFundedWork } = await import("./finance/funding-state");
    const created = await newFunding(200000);
    assert.equal(created.funding.totalDueMinor, n(20000000 + 1600000), "milestone + 8% fee (no VAT configured)");
    assert.equal(canStartFundedWork(created.funding).allowed, false, "unfunded: work cannot start");
    await assert.rejects(() => funding.requestFunding(created.funding.id, owner), /verification \(KYB\)/);
    await verifyAll();
    const requested = await funding.requestFunding(created.funding.id, owner);
    assert.equal(requested.status, "FUNDING_REQUESTED");
    assert.ok(requested.providerReference);
    assert.equal((await funding.syncFunding(created.funding.id)).outcome, "UNCHANGED", "provider still pending");
    assert.equal(canStartFundedWork(await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } })).allowed, false);

    provider.simulatePayment(requested.providerReference!, held(requested));
    const first = await deliver("lc-1", requested.providerReference!);
    assert.equal(first.outcome, "PROCESSED");
    const duplicate = await deliver("lc-1", requested.providerReference!);
    assert.equal(duplicate.outcome, "DUPLICATE");
    const funded = await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } });
    assert.equal(funded.status, "FUNDED_IN_ESCROW");
    assert.equal(canStartFundedWork(funded).allowed, true, "provider-confirmed funding opens the gate");
    let ledger = await postingsBy(funded.id);
    assert.equal(ledger.by("ESCROW_HELD"), held(funded));
    assert.equal(ledger.by("PLATFORM_REVENUE"), n(0), "no revenue while money is held");
    assert.equal(ledger.total, n(0));

    const instruction = await db.$transaction((tx) => funding.onMilestoneApproved(tx, created.milestone.id, owner));
    assert.equal(instruction.outcome, "QUEUED");
    await processKey(instruction.outboxKey!);
    const released = await db.milestoneFunding.findUniqueOrThrow({ where: { id: funded.id } });
    assert.equal(released.status, "RELEASED");
    assert.equal(released.releasedMinor, n(20000000));
    assert.equal(released.feeRecognisedMinor, n(1600000));
    ledger = await postingsBy(funded.id);
    assert.equal(ledger.by("ESCROW_HELD"), n(0), "nothing held after release");
    assert.equal(ledger.by("PLATFORM_REVENUE"), -n(1600000), "fee earned on release");
    assert.equal(ledger.by("PROVIDER_RECEIVABLE"), n(1600000));
    assert.equal(ledger.total, n(0), "balanced");
    const countAfter = ledger.count;
    await funding.syncFunding(funded.id);
    await deliver("lc-late", requested.providerReference!);
    assert.equal((await postingsBy(funded.id)).count, countAfter, "replays add nothing");
    const events = await db.milestoneFundingEvent.findMany({ where: { fundingId: funded.id }, orderBy: { createdAt: "asc" } });
    assert.deepEqual(events.map((e) => e.toStatus), ["FUNDING_REQUESTED", "FUNDED_IN_ESCROW", "RELEASE_REQUESTED", "RELEASED"], "full audit trail");
  });

  test("out-of-order provider events end in the right state with each effect once", async () => {
    await verifyAll();
    const created = await newFunding(100000);
    const requested = await funding.requestFunding(created.funding.id, owner);
    provider.simulatePayment(requested.providerReference!, held(requested));
    await provider.release(requested.providerReference!, `${run}-ooo`); // provider released before Kintovo processed "funded"
    const late = await deliver("ooo-released", requested.providerReference!, "escrow.released");
    assert.equal(late.status, 200);
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } });
    assert.equal(row.status, "RELEASED");
    await deliver("ooo-funded", requested.providerReference!, "escrow.funded");
    const ledger = await postingsBy(row.id);
    assert.equal(ledger.by("PLATFORM_REVENUE"), -n(800000));
    assert.equal(ledger.by("ESCROW_HELD"), n(0));
    assert.equal(ledger.total, n(0));
  });

  test("refund before release reverses the fee; no revenue is recognised", async () => {
    await verifyAll();
    const { funding: funded } = await fundAndConfirm(50000);
    const refund = await funding.requestRefund(funded.id, owner, "Professional did not start.");
    assert.equal(refund.outcome, "QUEUED");
    await processKey(refund.outboxKey!);
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: funded.id } });
    assert.equal(row.status, "REFUNDED");
    assert.equal(row.feeReversedMinor, n(400000));
    assert.equal(row.feeRecognisedMinor, n(0));
    const ledger = await postingsBy(row.id);
    assert.equal(ledger.by("PLATFORM_REVENUE"), n(0));
    assert.equal(ledger.by("COMMISSION_PENDING"), n(0));
    assert.equal(ledger.by("ESCROW_HELD"), n(0));
    assert.equal(ledger.total, n(0));
  });

  test("dispute: funds stay held, the provider decides; a split recognises the fee pro rata", async () => {
    await verifyAll();
    const { milestone, funding: funded } = await fundAndConfirm(200000);
    const hold = await db.$transaction((tx) => funding.onMilestoneDisputed(tx, milestone.id, owner));
    assert.equal(hold.outcome, "QUEUED");
    await processKey(hold.outboxKey!);
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: funded.id } })).status, "ON_HOLD_DISPUTE");
    assert.equal((await db.$transaction((tx) => funding.onMilestoneApproved(tx, milestone.id, owner))).outcome, "ALREADY", "approval cannot release disputed money");
    provider.simulateDecision(funded.providerReference!, n(5000000)); // provider adjudicator: ₦50,000 to the professional
    await deliver("split-decided", funded.providerReference!);
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: funded.id } });
    assert.equal(row.status, "PARTIALLY_RELEASED");
    assert.equal(row.releasedMinor, n(5000000));
    assert.equal(row.refundedMinor, n(15000000));
    assert.equal(row.feeRecognisedMinor, n(400000), "25% of the fee");
    assert.equal(row.feeRecognisedMinor + row.feeReversedMinor, row.platformFeeMinor);
    const ledger = await postingsBy(row.id);
    assert.equal(ledger.by("PLATFORM_REVENUE"), -n(400000));
    assert.equal(ledger.total, n(0));
  });

  test("release is held when the professional cannot receive funds", async () => {
    await verifyAll();
    const { milestone, funding: funded } = await fundAndConfirm(20000);
    await db.financialVerification.update({ where: { userId_kind: { userId: professional, kind: "INDIVIDUAL_KYC" } }, data: { status: "REQUIRES_REVIEW" } });
    const outcome = await db.$transaction((tx) => funding.onMilestoneApproved(tx, milestone.id, owner));
    assert.equal(outcome.outcome, "HELD");
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: funded.id } });
    assert.equal(row.status, "FUNDED_IN_ESCROW", "money stays with the provider");
    assert.equal(row.holdReason, "RECIPIENT_VERIFICATION");
    await verifyAll();
  });

  test("an amount mismatch changes nothing and parks the reported money in SUSPENSE; reconciliation reports it", async () => {
    await verifyAll();
    const created = await newFunding(100000);
    const requested = await funding.requestFunding(created.funding.id, owner);
    provider.simulatePayment(requested.providerReference!, held(requested) - n(100));
    const result = await deliver("mismatch", requested.providerReference!);
    assert.equal(result.status, 200);
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } });
    assert.equal(row.status, "FUNDING_REQUESTED");
    assert.equal(row.holdReason, "PROVIDER_AMOUNT_MISMATCH");
    const ledger = await postingsBy(row.id);
    assert.equal(ledger.by("SUSPENSE"), -(held(requested) - n(100)));
    assert.equal(ledger.total, n(0));
    const { reconcileFundings } = await import("./finance/reconciliation");
    const report = await reconcileFundings();
    ids.runs.push(report.runId);
    const mine = report.issues.filter((issue) => ids.fundings.some((id) => issue.detail.includes(id)));
    assert.deepEqual(mine.map((issue) => issue.kind), ["AMOUNT_MISMATCH"], "only the mismatched funding is flagged; all others reconcile");
  });

  test("forged, stale and unknown webhooks are rejected or parked", async () => {
    const { ingestProviderEvent } = await import("./finance/provider-events");
    const body = JSON.stringify({ eventId: `${run}-forged`, type: "escrow.released", reference: "mock_esc_none" });
    assert.equal((await ingestProviderEvent({ provider: "MOCK", rawBody: body, headers: new Headers({ "x-mock-escrow-signature": "t=1,v1=" + "0".repeat(64) }) })).status, 401);
    assert.equal((await deliver("stale", "mock_esc_none", "x", Math.floor(Date.now() / 1000) - 3600)).status, 401);
    const unknown = await deliver("unknown", `mock_esc_${run}_none`);
    assert.equal(unknown.outcome, "UNKNOWN_REFERENCE");
  });

  test("pay-after-approval fallback: due on approval, held on dispute, fee recognised on collection, events applied once", async () => {
    await setSetting("payment_model", { model: "PAY_AFTER_APPROVAL" });
    const created = await newFunding(100000);
    assert.equal(created.funding.model, "PAY_AFTER_APPROVAL");
    assert.equal((await db.$transaction((tx) => funding.onMilestoneApproved(tx, created.milestone.id, owner))).outcome, "DUE");
    await funding.applyFallbackEvent(created.funding.id, "PAYMENT_INITIATED", `${run}-p1`);
    await funding.applyFallbackEvent(created.funding.id, "COLLECTED", `${run}-p2`);
    await funding.applyFallbackEvent(created.funding.id, "COLLECTED", `${run}-p2`);
    const row = await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } });
    assert.equal(row.status, "COLLECTED");
    const ledger = await postingsBy(row.id);
    assert.equal(ledger.by("PLATFORM_REVENUE"), -n(800000));
    assert.equal(ledger.total, n(0));
    const disputed = await newFunding(30000);
    assert.equal((await db.$transaction((tx) => funding.onMilestoneDisputed(tx, disputed.milestone.id, owner))).outcome, "QUEUED");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: disputed.funding.id } })).status, "ON_HOLD_DISPUTE", "no payment request while disputed");
    await setSetting("payment_model", { model: "THIRD_PARTY_ESCROW" });
  });

  test("approval never queues a Paga transfer outside the wallet payment mode", async () => {
    const { queueCompensation, outboxKeys } = await import("./outbox-handlers");
    const fake = `${run}-obligation`;
    await queueCompensation(db, fake);
    assert.equal(await db.outboxEvent.count({ where: { idempotencyKey: outboxKeys.compensation(fake) } }), 0);
  });

  test("staff transfer and retry cannot switch a milestone between Paga and direct payment", async () => {
    const { transferApprovedMilestoneCompensation, reconcilePagaCompensationTransfer } = await import("./paga-compensation");
    process.env.PAGA_ENABLE_SANDBOX = "true";
    const calls = fetchCalls;
    const m = await newMilestone(1000);
    const obligation = await db.compensationObligation.create({ data: {
      reference: `${run}-rail`, projectId: ids.project, milestoneId: m.id, recipientId: professional,
      createdById: owner, amount: 1000, currency: "NGN", provider: "PAGA", simulated: false,
    } });
    try {
      const source = await db.pagaAccount.create({ data: { organisationId: ids.org, accountReference: `${run}-o`, provisioningReference: `${run}-op`, status: "ACTIVE" } });
      const dest = await db.pagaAccount.create({ data: { userId: professional, accountReference: `${run}-p`, provisioningReference: `${run}-pp`, status: "ACTIVE" } });
      await setSetting("payment_model", { model: "PAY_AFTER_APPROVAL" });
      await transferApprovedMilestoneCompensation(obligation.id);
      assert.equal(await db.pagaCompensationTransfer.count({ where: { obligationId: obligation.id } }), 0);
      await setSetting("payment_model", { model: "WALLET" });
      await db.compensationObligation.update({ where: { id: obligation.id }, data: { platformFeeMinor: BigInt(500) } });
      await transferApprovedMilestoneCompensation(obligation.id);
      const held = await db.compensationObligation.findUniqueOrThrow({ where: { id: obligation.id }, include: { pagaTransfer: true } });
      assert.equal(held.pagaTransfer, null);
      assert.match(held.failureReason ?? "", /fee collection/);
      await db.compensationObligation.update({ where: { id: obligation.id }, data: { platformFeeMinor: null, failureReason: null } });
      await setSetting("payment_model", { model: "PAY_AFTER_APPROVAL" });
      const prior = await db.pagaCompensationTransfer.create({ data: {
        obligationId: obligation.id, sourceAccountId: source.id, destinationAccountId: dest.id,
        referenceNumber: `${run}-transfer`, amountMinor: BigInt(100000),
      } });
      assert.equal((await reconcilePagaCompensationTransfer(prior.id)).success, false);
      const result = await db.$transaction(tx => funding.createFundingForMilestone(tx, m.id));
      assert.equal(result.funding, null);
      assert.match(result.reason ?? "", /wallet transfer already exists/);
      await db.pagaCompensationTransfer.delete({ where: { id: prior.id } });
      const created = await db.$transaction(tx => funding.createFundingForMilestone(tx, m.id));
      assert.ok(created.funding);
      ids.fundings.push(created.funding.id);
      await setSetting("payment_model", { model: "WALLET" });
      await transferApprovedMilestoneCompensation(obligation.id);
      assert.equal(await db.pagaCompensationTransfer.count({ where: { obligationId: obligation.id } }), 0);
      assert.equal(fetchCalls, calls);
    } finally {
      await db.pagaCompensationTransfer.deleteMany({ where: { obligationId: obligation.id } });
      await db.pagaAccount.deleteMany({ where: { OR: [{ organisationId: ids.org }, { userId: professional }] } });
      await db.compensationObligation.delete({ where: { id: obligation.id } });
      await setSetting("payment_model", { model: "THIRD_PARTY_ESCROW" });
      delete process.env.PAGA_ENABLE_SANDBOX;
    }
  });

  test("DR-004 wallet mode: one payment mode at a time, never both; KYC before a Paga account; no network", async () => {
    const wallet = await import("./wallet");
    const { ensurePagaUserAccount, ensurePagaOrganisationAccount } = await import("./paga-accounts");
    const callsBefore = fetchCalls;
    process.env.PAGA_ENABLE_SANDBOX = "true";
    const parties = { organisationId: ids.org, professionalUserId: professional };
    const obligation = await db.compensationObligation.create({ data: { reference: `${run}-wallet-obl`, projectId: ids.project, recipientId: professional, createdById: owner, amount: 1000, currency: "NGN", provider: "PAGA", simulated: false } });
    try {
      await setSetting("payment_model", { model: "WALLET" });
      assert.equal(await funding.paymentMode(db, parties), "WALLET");
      assert.equal(await funding.activePaymentModel(db, parties), null, "no Paystack or escrow funding record is created in wallet mode");
      assert.equal(await wallet.walletModeFor(db, parties), true);
      assert.equal(await wallet.obligationPaidByWallet(obligation.id), true, "an approved milestone is paid Paga to Paga");

      await setSetting("payment_model", { model: "PAY_AFTER_APPROVAL" });
      assert.equal(await wallet.obligationPaidByWallet(obligation.id), false, "in the Paystack mode, no Paga transfer");
      await setSetting("payment_model", { model: "WALLET" });
      process.env.PAGA_ENABLE_SANDBOX = "false";
      assert.equal(await wallet.obligationPaidByWallet(obligation.id), false, "Paga switched off: no transfer");
      process.env.PAGA_ENABLE_SANDBOX = "true";

      // A person and a business that haven't been verified yet.
      const fresh = await db.user.create({ data: { name: "Unverified Person", email: `${run}-unverified@example.test`, passwordHash: "x" } });
      const freshOrg = await db.organisation.create({ data: { name: `${run} unverified org`, memberships: { create: { userId: fresh.id, role: "OWNER" } } } });
      try {
        await assert.rejects(ensurePagaUserAccount(fresh.id), /before identity verification/, "no Paga account before KYC");
        await assert.rejects(ensurePagaOrganisationAccount(freshOrg.id), /before business verification/, "no Paga account before KYB");
        assert.equal(await db.pagaAccount.count({ where: { OR: [{ userId: fresh.id }, { organisationId: freshOrg.id }] } }), 0);
        assert.equal(fetchCalls, callsBefore, "Paga was never called");
      } finally {
        await db.organisationMembership.deleteMany({ where: { organisationId: freshOrg.id } });
        await db.organisation.delete({ where: { id: freshOrg.id } });
        await db.user.delete({ where: { id: fresh.id } });
      }
    } finally {
      delete process.env.PAGA_ENABLE_SANDBOX;
      await db.compensationObligation.delete({ where: { id: obligation.id } });
      await setSetting("payment_model", { model: "THIRD_PARTY_ESCROW" });
    }
  });

  test("5B pre-check: a repeated instruction key is a no-op, and PROCESSING is never taken as done", async () => {
    await verifyAll();
    const { funding: funded, milestone } = await fundAndConfirm(40000);
    const ref = funded.providerReference!;
    const approval = await db.$transaction((tx) => funding.onMilestoneApproved(tx, milestone.id, owner));
    assert.equal(approval.outcome, "QUEUED");
    provider.simulateProcessing(ref); // the provider accepted an earlier attempt and is still working on it
    await processKey(approval.outboxKey!);
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: funded.id } })).status, "RELEASE_REQUESTED", "not released while the provider is processing");
    assert.equal((await postingsBy(funded.id)).by("PLATFORM_REVENUE"), n(0), "no revenue while processing");
    assert.equal((await funding.syncFunding(funded.id)).outcome, "UNCHANGED");

    const second = await fundAndConfirm(40000);
    const ref2 = second.funding.providerReference!;
    const key = `escrow.release:${second.funding.id}`;
    await provider.release(ref2, key);
    await provider.release(ref2, key); // a retry with the same key: no second instruction, no error
    await assert.rejects(provider.release(ref2, `${key}:other`), /cannot release/, "a different key is a new instruction and is refused");
    const third0 = await fundAndConfirm(10000);
    const ref3 = third0.funding.providerReference!;
    provider.simulateProcessing(ref3);
    await assert.rejects(provider.release(ref3, "retry-key"), /cannot release/, "refused while not funded");
    provider.simulatePayment(ref3, held(third0.funding));
    await provider.release(ref3, "retry-key"); // a rejected attempt did not use up the key
    assert.equal((await provider.getStatus(ref3)).state, "RELEASED");
    const synced = await funding.syncFunding(second.funding.id);
    assert.equal(synced.status, "RELEASED");
    const ledger = await postingsBy(second.funding.id);
    assert.equal(ledger.by("PLATFORM_REVENUE"), -n(320000), "fee recognised once");
    assert.equal(ledger.total, n(0));

    const third = await fundAndConfirm(30000);
    const dispute = await db.$transaction((tx) => funding.onMilestoneDisputed(tx, third.milestone.id, owner));
    await processKey(dispute.outboxKey!);
    await provider.openDispute(third.funding.providerReference!, dispute.outboxKey!); // a redelivered instruction
    assert.equal(provider.disputeCount(third.funding.providerReference!), 1, "the provider is notified of the dispute once");
  });

  test("5B pre-check: a redelivered webhook whose first processing failed is processed, not dropped as a duplicate", async () => {
    await verifyAll();
    const created = await newFunding(60000);
    const requested = await funding.requestFunding(created.funding.id, owner);
    provider.simulatePayment(requested.providerReference!, held(requested));
    provider.failNextRequests(1); // the status query fails during the first delivery
    const first = await deliver("redeliver", requested.providerReference!);
    assert.equal(first.outcome, "FAILED");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } })).status, "FUNDING_REQUESTED");
    const again = await deliver("redeliver", requested.providerReference!);
    assert.equal(again.outcome, "PROCESSED", "the provider's retry is used");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } })).status, "FUNDED_IN_ESCROW");
    assert.equal((await deliver("redeliver", requested.providerReference!)).outcome, "DUPLICATE", "after success, a redelivery is only acknowledged");
    assert.equal((await postingsBy(created.funding.id)).by("ESCROW_HELD"), held(requested), "held recorded once");
  });

  test("5B pre-check: an event stored but never finished (a crash) is picked up by the retry sweep", async () => {
    await verifyAll();
    const created = await newFunding(50000);
    const requested = await funding.requestFunding(created.funding.id, owner);
    provider.simulatePayment(requested.providerReference!, held(requested));
    ids.refs.push(requested.providerReference!);
    const stuck = await db.providerEvent.create({ data: { provider: "MOCK", eventId: `${run}-stuck`, eventType: "funding.updated", reference: requested.providerReference!, payloadHash: "x", receivedAt: new Date(Date.now() - 10 * 60 * 1000) } });
    const fresh = await db.providerEvent.create({ data: { provider: "MOCK", eventId: `${run}-fresh`, eventType: "funding.updated", reference: requested.providerReference!, payloadHash: "y" } });
    const { retryFailedProviderEvents } = await import("./finance/provider-events");
    await retryFailedProviderEvents(500);
    assert.equal((await db.providerEvent.findUniqueOrThrow({ where: { id: stuck.id } })).status, "PROCESSED");
    assert.equal((await db.providerEvent.findUniqueOrThrow({ where: { id: fresh.id } })).status, "RECEIVED", "an event still being handled is left alone");
    assert.equal((await db.milestoneFunding.findUniqueOrThrow({ where: { id: created.funding.id } })).status, "FUNDED_IN_ESCROW");
  });

  test("nothing reached the network", () => {
    assert.equal(fetchCalls, 0);
  });
});
