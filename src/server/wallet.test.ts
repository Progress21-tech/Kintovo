import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

/**
 * Wallet pages (DR-004): the figures a Specialist and a business see, and the rule that a business
 * withdrawal only ever pays the business's own bank account. No Paga call is made.
 */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `wal_${randomUUID().slice(0, 8)}`;

describe("wallet summaries (database)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  const ids = { users: [] as string[], org: "", project: "", accounts: [] as string[], obligations: [] as string[], banks: [] as string[], withdrawals: [] as string[] };
  let pro = "", owner = "", orgAccount = "", proAccount = "";
  const originalFetch = globalThis.fetch;

  before(async () => {
    globalThis.fetch = (async () => { throw new Error("No network in wallet tests."); }) as typeof fetch;
    ({ db } = await import("./db"));
    const [o, p] = await Promise.all(["owner", "pro"].map((n) => db.user.create({ data: { name: `${n} ${run}`, email: `${run}-${n}@example.test`, passwordHash: "x" } })));
    owner = o.id; pro = p.id; ids.users = [o.id, p.id];
    const org = await db.organisation.create({ data: { name: `${run} Ltd`, memberships: { create: { userId: owner, role: "OWNER", canApproveSpend: true } } } });
    ids.org = org.id;
    ids.project = (await db.project.create({ data: { organisationId: org.id, createdById: owner, title: `${run} project`, status: "ACTIVE" } })).id;
    const a1 = await db.pagaAccount.create({ data: { organisationId: org.id, accountReference: `${run}-o`, provisioningReference: `${run}-op`, accountNumber: `9${run.slice(4, 12)}0`, status: "ACTIVE", lastBalanceMinor: BigInt(50_000_00), lastBalanceSyncedAt: new Date() } });
    const a2 = await db.pagaAccount.create({ data: { userId: pro, accountReference: `${run}-p`, provisioningReference: `${run}-pp`, accountNumber: `8${run.slice(4, 12)}0`, status: "ACTIVE", lastBalanceMinor: BigInt(30_000_00), lastBalanceSyncedAt: new Date() } });
    orgAccount = a1.id; proAccount = a2.id; ids.accounts = [a1.id, a2.id];
    // One completed payment (₦30,000), one approved milestone not yet paid (₦20,000).
    const paid = await db.compensationObligation.create({ data: { reference: `${run}-paid`, projectId: ids.project, recipientId: pro, createdById: owner, amount: 30000, currency: "NGN", status: "PROVIDER_CONFIRMED_PAID", provider: "PAGA", simulated: false } });
    const due = await db.compensationObligation.create({ data: { reference: `${run}-due`, projectId: ids.project, recipientId: pro, createdById: owner, amount: 20000, currency: "NGN", status: "PENDING", provider: "PAGA", simulated: false } });
    ids.obligations = [paid.id, due.id];
    await db.pagaCompensationTransfer.create({ data: { obligationId: paid.id, sourceAccountId: orgAccount, destinationAccountId: proAccount, referenceNumber: `${run}-t1`, amountMinor: BigInt(30_000_00), completedAt: new Date() } });
    await db.pagaAccountLedgerEntry.create({ data: { accountId: orgAccount, reference: `${run}-dep`, direction: "CREDIT", kind: "PROVIDER_FUNDING", amountMinor: BigInt(80_000_00) } });
    // The Specialist asked to withdraw ₦10,000 (in review).
    const bank = await db.pagaBankDestination.create({ data: { userId: pro, bankPublicId: randomUUID(), bankName: "Test Bank", accountNumberCipher: "x", accountNumberLast4: "1234", accountHolderName: "PRO PERSON", validatedAt: new Date(), isDefault: true } });
    ids.banks.push(bank.id);
    ids.withdrawals.push((await db.withdrawalRequest.create({ data: { userId: pro, amount: 10000, currency: "NGN", pagaBankDestinationId: bank.id, reviewAfter: new Date(Date.now() + 86_400_000) } })).id);
  });

  after(async () => {
    globalThis.fetch = originalFetch;
    await db.withdrawalRequest.deleteMany({ where: { id: { in: ids.withdrawals } } });
    await db.pagaBankDestination.deleteMany({ where: { id: { in: ids.banks } } });
    await db.pagaCompensationTransfer.deleteMany({ where: { obligationId: { in: ids.obligations } } });
    await db.pagaAccountLedgerEntry.deleteMany({ where: { accountId: { in: ids.accounts } } });
    await db.compensationObligation.deleteMany({ where: { id: { in: ids.obligations } } });
    await db.pagaAccount.deleteMany({ where: { id: { in: ids.accounts } } });
    await db.auditLog.deleteMany({ where: { actorId: { in: ids.users } } });
    await db.project.deleteMany({ where: { id: ids.project } });
    await db.organisationMembership.deleteMany({ where: { organisationId: ids.org } });
    await db.organisation.deleteMany({ where: { id: ids.org } });
    await db.user.deleteMany({ where: { id: { in: ids.users } } });
  });

  test("Paga withdrawal requires independent approval and the personal wallet owner's bank", async () => {
    const { approvePagaWithdrawal } = await import("./paga-payouts");
    const original = process.env.PAGA_PAYOUT_CALLBACK_URL;
    const requestId = ids.withdrawals[0];
    const request = await db.withdrawalRequest.findUniqueOrThrow({ where: { id: requestId } });
    try {
      process.env.PAGA_PAYOUT_CALLBACK_URL = "https://example.test/api/webhooks/paga/payouts";
      await db.withdrawalRequest.update({ where: { id: requestId }, data: { reviewAfter: new Date(0) } });
      await assert.rejects(approvePagaWithdrawal({ requestId, reviewerId: pro, note: "Self" }), /different reviewer/);
      await db.withdrawalRequest.update({ where: { id: requestId }, data: { userId: owner } });
      await assert.rejects(approvePagaWithdrawal({ requestId, reviewerId: pro, note: "Wrong bank" }), /does not belong to this person/);
      assert.equal(await db.pagaPayout.count({ where: { withdrawalRequestId: requestId } }), 0);
    } finally {
      await db.withdrawalRequest.update({ where: { id: requestId }, data: { reviewAfter: request.reviewAfter, userId: pro } });
      if (original === undefined) delete process.env.PAGA_PAYOUT_CALLBACK_URL;
      else process.env.PAGA_PAYOUT_CALLBACK_URL = original;
    }
  });

  test("Specialist wallet: available = balance − withdrawals in review; earned, on its way and activity are right", async () => {
    const { walletSummary } = await import("./wallet");
    const w = await walletSummary({ kind: "user", id: pro });
    assert.equal(w.balanceMinor, BigInt(30_000_00));
    assert.equal(w.reservedMinor, BigInt(10_000_00), "the withdrawal in review is held");
    assert.equal(w.availableMinor, BigInt(20_000_00));
    assert.equal(w.totalInMinor, BigInt(30_000_00), "total earned");
    assert.equal(w.pendingMinor, BigInt(20_000_00), "approved work not yet paid in");
    assert.deepEqual(w.activity.map((a) => `${a.label}:${a.direction}:${a.status}`).sort(), ["Payment received:IN:COMPLETED", "Withdrawal to bank:OUT:IN_REVIEW"]);
    assert.equal(w.bank?.accountNumberLast4, "1234");
  });

  test("business wallet: balance, due for approved work, paid to talent, deposits; nothing from the Specialist's own withdrawals", async () => {
    const { walletSummary } = await import("./wallet");
    const w = await walletSummary({ kind: "organisation", id: ids.org });
    assert.equal(w.availableMinor, BigInt(50_000_00));
    assert.equal(w.reservedMinor, BigInt(0), "a Specialist's withdrawal never reduces the business's balance");
    assert.equal(w.pendingMinor, BigInt(20_000_00));
    assert.equal(w.totalOutMinor, BigInt(30_000_00));
    assert.deepEqual(w.activity.map((a) => `${a.label.startsWith("Paid to") ? "Paid" : a.label}:${a.direction}`).sort(), ["Deposit:IN", "Paid:OUT"]);
  });

  test("a business withdrawal can never pay a bank account that isn't the business's own", async () => {
    const { approvePagaWithdrawal } = await import("./paga-payouts");
    const before = process.env.PAGA_PAYOUT_CALLBACK_URL;
    process.env.PAGA_PAYOUT_CALLBACK_URL = "https://kintovo.test/api/webhooks/paga/payouts";
    const forged = await db.withdrawalRequest.create({ data: { userId: owner, organisationId: ids.org, amount: 5000, currency: "NGN", pagaBankDestinationId: ids.banks[0], reviewAfter: new Date(Date.now() - 1000) } });
    ids.withdrawals.push(forged.id);
    try {
      await assert.rejects(approvePagaWithdrawal({ requestId: forged.id, reviewerId: pro, note: "Test approval" }), /does not belong to the wallet/);
      assert.equal((await db.withdrawalRequest.findUniqueOrThrow({ where: { id: forged.id } })).status, "PENDING_REVIEW", "nothing changed");
    } finally {
      if (before === undefined) delete process.env.PAGA_PAYOUT_CALLBACK_URL; else process.env.PAGA_PAYOUT_CALLBACK_URL = before;
    }
  });

  test("paused USD funding leaves historical wallet credits and queued top-ups for Finance", async (t) => {
    const { enqueue, processOutbox } = await import("./outbox");
    const { pagaSha512 } = await import("./paga");
    const { POST: usdNotification } = await import("@/app/api/webhooks/paga/usd/route");
    const { POST: accountNotification } = await import("@/app/api/webhooks/paga/accounts/route");
    const account = await db.pagaAccount.findUniqueOrThrow({ where: { id: orgAccount } });
    const collection = await db.pagaUsdCollection.create({ data: {
      accountId: account.id, referenceNumber: `${run}-usd`, topUpReference: `${run}-usd-credit`,
      requestedNgnMinor: BigInt(100_000), status: "TOP_UP_PENDING", creditedAmountMinor: BigInt(100_000),
    } });
    const jobKey = `paga.usdTopUp:${collection.id}`;
    const env = {
      PAGA_ENVIRONMENT: "sandbox", PAGA_ENABLE_SANDBOX: "true",
      PAGA_SANDBOX_PUBLIC_KEY: "fixture-public", PAGA_SANDBOX_SECRET_KEY: "fixture-secret",
      PAGA_SANDBOX_HASH_KEY: "fixture-hash",
    };
    const original = new Map(Object.keys(env).map(key => [key, process.env[key]]));
    t.after(async () => {
      for (const [key, value] of original) {
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
      }
      await db.outboxEvent.deleteMany({ where: { idempotencyKey: jobKey } });
      await db.pagaUsdCollection.delete({ where: { id: collection.id } });
    });
    Object.assign(process.env, env);
    const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("No provider calls expected"); });
    await enqueue(db, { type: "paga.usdTopUp", idempotencyKey: jobKey, payload: { collectionId: collection.id } });

    assert.equal((await usdNotification()).status, 200);
    assert.deepEqual(await processOutbox({ onlyKey: jobKey }), { claimed: 1, done: 1, retry: 0, dead: 0 });
    const job = await db.outboxEvent.findUniqueOrThrow({ where: { idempotencyKey: jobKey } });
    assert.match(job.note ?? "", /Finance must reconcile/);

    const time = new Date().toISOString();
    const body = {
      event: "SUBSIDIARY_ACCOUNT_TOP_UP_COMPLETE", statusCode: "0", transactionType: "CREDIT",
      notificationId: `${run}-notice`, externalReferenceNumber: collection.topUpReference,
      transactionDate: time, accountNumber: account.accountNumber, accountReference: account.accountReference,
      amount: "1000.00",
      hash: pagaSha512([collection.topUpReference, time, "1000.00", account.accountNumber], env.PAGA_SANDBOX_HASH_KEY),
    };
    for (let delivery = 0; delivery < 2; delivery += 1) {
      const request = new Request("http://localhost/api/webhooks/paga/accounts", { method: "POST", body: JSON.stringify(body) });
      assert.deepEqual(await (await accountNotification(request)).json(), { status: "SUCCESS" });
    }
    assert.deepEqual(await db.pagaUsdCollection.findUniqueOrThrow({ where: { id: collection.id } }), collection);
    assert.equal(await db.pagaAccountLedgerEntry.count({ where: { accountId: account.id, reference: collection.topUpReference } }), 0);
    assert.equal((await db.pagaAccount.findUniqueOrThrow({ where: { id: account.id } })).lastBalanceMinor, account.lastBalanceMinor);
    assert.equal(fetch.mock.callCount(), 0);
  });

  test("wallet set-up checklist: not verified, wallet open, bank linked", async () => {
    const { walletSetup } = await import("./wallet");
    assert.deepEqual(await walletSetup({ kind: "user", id: pro }), { verified: false, walletOpen: true, walletError: null, bankLinked: true });
    assert.deepEqual(await walletSetup({ kind: "organisation", id: ids.org }), { verified: false, walletOpen: true, walletError: null, bankLinked: false });
  });
});
