import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";

/** Shadow ledger (ADR-007): posting rules, projection from payment records, reconciliation. */
const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
const run = `lg_${randomUUID().slice(0, 8)}`;

describe("ledger posting rules", () => {
  let ledger: typeof import("./ledger");
  before(async () => { ledger = await import("./ledger"); });
  const owner = { type: "USER" as const, id: "u1" };
  const entry = (lines: { asset: string; amountMinor: bigint }[]) => ({ type: "T", key: "k", sourceType: "S", sourceId: "1", occurredAt: new Date(), lines: lines.map((line, i) => ({ owner, purpose: `P${i}`, ...line })) });

  test("an entry must balance", () => {
    assert.throws(() => ledger.validateJournal(entry([{ asset: "NGN", amountMinor: BigInt(100) }, { asset: "NGN", amountMinor: BigInt(-90) }])), /does not balance/);
    ledger.validateJournal(entry([{ asset: "NGN", amountMinor: BigInt(100) }, { asset: "NGN", amountMinor: BigInt(-100) }]));
  });

  test("different assets never offset each other (USD is not USDT, NGN is not USD)", () => {
    assert.throws(() => ledger.validateJournal(entry([{ asset: "NGN", amountMinor: BigInt(100) }, { asset: "USD", amountMinor: BigInt(-100) }])), /does not balance/);
  });

  test("USDT postings are refused until a network is approved", () => {
    assert.equal(ledger.KNOWN_ASSETS.USDT.kind, "DIGITAL_ASSET");
    assert.equal(ledger.KNOWN_ASSETS.USDT.decimals, 6);
    assert.throws(() => ledger.validateJournal(entry([{ asset: "USDT", amountMinor: BigInt(1) }, { asset: "USDT", amountMinor: BigInt(-1) }])), /no approved network/);
  });

  test("unknown assets and zero amounts are refused; whole amounts convert to minor units", () => {
    assert.throws(() => ledger.validateJournal(entry([{ asset: "XYZ", amountMinor: BigInt(1) }, { asset: "XYZ", amountMinor: BigInt(-1) }])), /Unknown asset/);
    assert.throws(() => ledger.validateJournal(entry([{ asset: "NGN", amountMinor: BigInt(0) }, { asset: "NGN", amountMinor: BigInt(0) }])), /Zero-amount/);
    assert.equal(ledger.toMinor(250000, "NGN"), BigInt(25000000));
  });
});

describe("ledger projection and reconciliation (database)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  const ids = { users: [] as string[], accounts: [] as string[], obligation: "", transfer: "" };

  before(async () => {
    ({ db } = await import("./db"));
    const [payer, recipient] = await Promise.all(["payer", "recipient"].map((name) => db.user.create({ data: { name, email: `${run}-${name}@example.test`, passwordHash: "x" } })));
    ids.users = [payer.id, recipient.id];
    const [payerAccount, recipientAccount] = await Promise.all([payer, recipient].map((user, i) => db.pagaAccount.create({ data: { userId: user.id, accountReference: `${run}-acct-${i}`, provisioningReference: `${run}-prov-${i}`, status: "ACTIVE" } })));
    ids.accounts = [payerAccount.id, recipientAccount.id];
    const obligation = await db.compensationObligation.create({ data: { reference: `${run}-obl`, recipientId: recipient.id, createdById: payer.id, amount: 1000, currency: "NGN", status: "PROVIDER_CONFIRMED_PAID", provider: "PAGA", simulated: false } });
    ids.obligation = obligation.id;
    const transfer = await db.pagaCompensationTransfer.create({ data: { obligationId: obligation.id, sourceAccountId: payerAccount.id, destinationAccountId: recipientAccount.id, referenceNumber: `${run}-trf`, amountMinor: BigInt(100000), completedAt: new Date() } });
    ids.transfer = transfer.id;
    // Paga reports: the payer funded 5,000 NGN, then the transfer's source-side debit (covered by the settlement rule).
    await db.pagaAccountLedgerEntry.createMany({ data: [
      { accountId: payerAccount.id, reference: `${run}-fund`, direction: "CREDIT", kind: "PROVIDER_FUNDING", amountMinor: BigInt(500000), currency: "NGN" },
      { accountId: payerAccount.id, reference: `${run}-trf`, direction: "DEBIT", kind: "ADJUSTMENT", amountMinor: BigInt(100000), currency: "NGN" },
    ] });
    await db.pagaAccount.update({ where: { id: payerAccount.id }, data: { lastBalanceMinor: BigInt(400000), lastBalanceSyncedAt: new Date() } });
  });

  after(async () => {
    const entries = await db.pagaAccountLedgerEntry.findMany({ where: { accountId: { in: ids.accounts } }, select: { id: true } });
    await db.journalEntry.deleteMany({ where: { sourceId: { in: [ids.obligation, ...entries.map((entry) => entry.id)] } } });
    await db.ledgerAccount.deleteMany({ where: { ownerId: { in: ids.users } } });
    await db.pagaAccountLedgerEntry.deleteMany({ where: { accountId: { in: ids.accounts } } });
    await db.pagaCompensationTransfer.deleteMany({ where: { id: ids.transfer } });
    await db.compensationObligation.deleteMany({ where: { id: ids.obligation } });
    await db.pagaAccount.deleteMany({ where: { id: { in: ids.accounts } } });
    await db.user.deleteMany({ where: { id: { in: ids.users } } });
  });

  test("projects obligations, settlements and wallet movements once, with the right balances", async () => {
    const { projectLedger } = await import("./ledger-projector");
    const { accountBalance } = await import("./ledger");
    await projectLedger();
    const payer = { type: "USER" as const, id: ids.users[0] };
    const recipient = { type: "USER" as const, id: ids.users[1] };
    assert.equal(await accountBalance(payer, "COMPENSATION_EXPENSE", "NGN"), BigInt(100000));
    assert.equal(await accountBalance(payer, "COMPENSATION_PAYABLE", "NGN"), BigInt(0), "recognised and settled");
    assert.equal(await accountBalance(payer, "PAGA_WALLET", "NGN"), BigInt(400000), "funded 5,000 then paid 1,000 (the transfer's Paga entry is not counted twice)");
    assert.equal(await accountBalance(recipient, "PAGA_WALLET", "NGN"), BigInt(100000));
    assert.equal(await accountBalance(recipient, "COMPENSATION_INCOME", "NGN"), BigInt(-100000));
    const entries = await db.journalEntry.count({ where: { sourceId: ids.obligation } });
    await projectLedger();
    assert.equal(await db.journalEntry.count({ where: { sourceId: ids.obligation } }), entries, "a second run posts nothing new");
  });

  test("reconciliation agrees with the payment records, and flags a disagreement", async () => {
    const { reconcileLedger } = await import("./ledger-projector");
    const mine = (issues: { detail: string }[]) => issues.filter((issue) => ids.users.some((id) => issue.detail.includes(id)) || ids.accounts.some((id) => issue.detail.includes(id)));
    assert.deepEqual(mine((await reconcileLedger()).issues), []);
    await db.pagaAccount.update({ where: { id: ids.accounts[0] }, data: { lastBalanceMinor: BigInt(399000) } });
    const flagged = mine((await reconcileLedger()).issues);
    assert.equal(flagged.length, 1);
    assert.equal((flagged[0] as { kind: string }).kind, "WALLET_MISMATCH");
  });
});
