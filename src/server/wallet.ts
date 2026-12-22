import { db } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";
import { sandboxCallsAllowed } from "@/server/finance/escrow-provider";
import { isSandboxTester } from "@/server/finance/sandbox";
import { paymentMode, PAYMENT_MODEL_SETTING } from "@/server/finance/funding";
import { effectiveStatus } from "@/server/finance/verification";

type Env = NodeJS.ProcessEnv;
type Viewer = { email: string | null } | null | undefined;

/**
 * The Paga wallet model (DR-004, docs/finance/30): every business, Specialist and Creator has a
 * Paga virtual account; a business funds its account, milestone approval moves money Paga →
 * Paga, and Specialists withdraw to their own bank after Finance review. Paga holds the money
 * under its licence; Kintovo never does. Sandbox only.
 *
 * Active when the `payment_model` setting is `WALLET` and Paga Sandbox is enabled. Only one
 * payment model runs at a time, so a milestone is never paid both through Paga and Paystack.
 * In production, only named testers (the same rule as Paystack and Prembly).
 */
export function pagaSandboxEnabled(env: Env = process.env) {
  return env.PAGA_ENABLE_SANDBOX === "true" && sandboxCallsAllowed(env);
}

async function walletSettingOn(client: { platformSetting: typeof db.platformSetting } = db) {
  const row = await client.platformSetting.findUnique({ where: { key: PAYMENT_MODEL_SETTING } });
  return (row?.value as Record<string, unknown> | null)?.model === "WALLET";
}

/** Whether this person sees the wallet screens (Wallet & payouts, Add funds). */
export async function walletFeatures(viewer: Viewer, env: Env = process.env) {
  if (!pagaSandboxEnabled(env) || !isSandboxTester(viewer, env)) return false;
  return walletSettingOn();
}

/** Whether a payment between these parties runs through Paga wallets. */
export async function walletModeFor(client: Parameters<typeof paymentMode>[0], parties: { organisationId: string; professionalUserId: string }, env: Env = process.env) {
  if (!pagaSandboxEnabled(env)) return false;
  return (await paymentMode(client, parties)) === "WALLET";
}

/** The parties of a compensation obligation (milestone, campaign fee or campaign bonus). */
type Client = Prisma.TransactionClient | typeof db;

export async function obligationParties(obligationId: string, client: Client = db) {
  const o = await client.compensationObligation.findUnique({
    where: { id: obligationId },
    select: { recipientId: true, milestoneId: true, project: { select: { organisationId: true } }, campaignCreator: { select: { campaign: { select: { organisationId: true } } } }, attribution: { select: { campaignCreator: { select: { campaign: { select: { organisationId: true } } } } } } },
  });
  const organisationId = o?.project?.organisationId ?? o?.campaignCreator?.campaign.organisationId ?? o?.attribution?.campaignCreator.campaign.organisationId ?? null;
  if (!o?.recipientId || !organisationId) return null;
  return { organisationId, professionalUserId: o.recipientId, milestoneId: o.milestoneId };
}

/**
 * Whether this obligation should be paid by a Paga transfer: wallet mode for its parties, and no
 * Paystack payment record for the same milestone (never both).
 */
export async function obligationPaidByWallet(obligationId: string, client: Client = db) {
  const parties = await obligationParties(obligationId, client);
  if (!parties || !(await walletModeFor(client, parties))) return false;
  if (parties.milestoneId && await client.milestoneFunding.findUnique({ where: { milestoneId: parties.milestoneId }, select: { id: true } })) return false;
  return true;
}

/** KYC first (DR-004): a Paga account is opened only for a verified person or business. */
export async function walletOwnerVerified(owner: { kind: "user" | "organisation"; id: string }, client = db) {
  const v = owner.kind === "user"
    ? await client.financialVerification.findUnique({ where: { userId_kind: { userId: owner.id, kind: "INDIVIDUAL_KYC" } } })
    : await client.financialVerification.findUnique({ where: { organisationId_kind: { organisationId: owner.id, kind: "BUSINESS_KYB" } } });
  return effectiveStatus(v) === "VERIFIED";
}

export type WalletOwner = { kind: "user" | "organisation"; id: string };
export type WalletActivity = { id: string; at: Date; label: string; detail: string; amountMinor: bigint; direction: "IN" | "OUT"; status: "COMPLETED" | "PENDING" | "FAILED" | "IN_REVIEW" };

const WITHDRAWAL_RESERVED = ["PENDING_REVIEW", "APPROVED", "PROCESSING"] as const;
const minor = (whole: number) => BigInt(whole) * BigInt(100);

/**
 * Everything a wallet page shows (balance cards and one activity list), from Kintovo's own
 * records of what Paga confirmed. The balance is Paga's last reported balance; "available" is that
 * minus withdrawals still being reviewed or processed.
 */
export async function walletSummary(owner: WalletOwner) {
  const account = await db.pagaAccount.findUnique({ where: owner.kind === "user" ? { userId: owner.id } : { organisationId: owner.id } });
  const ownerWhere = owner.kind === "user" ? { userId: owner.id, organisationId: null } : { organisationId: owner.id };
  // Activity is paginated. Money and review state must cover the entire wallet history.
  const [withdrawals, transfersIn, transfersOut, deposits, bank, reserved, paid, incoming, outgoing, pending] = await Promise.all([
    db.withdrawalRequest.findMany({ where: ownerWhere, orderBy: { requestedAt: "desc" }, take: 100, include: { pagaBankDestination: { select: { bankName: true, accountNumberLast4: true } } } }),
    account ? db.pagaCompensationTransfer.findMany({ where: { destinationAccountId: account.id }, orderBy: { createdAt: "desc" }, take: 200, include: { obligation: { select: { reference: true, milestone: { select: { title: true, project: { select: { title: true } } } }, campaignCreator: { select: { campaign: { select: { title: true } } } } } } } }) : [],
    account ? db.pagaCompensationTransfer.findMany({ where: { sourceAccountId: account.id }, orderBy: { createdAt: "desc" }, take: 200, include: { obligation: { select: { reference: true, recipient: { select: { name: true } }, milestone: { select: { title: true, project: { select: { title: true } } } } } } } }) : [],
    account ? db.pagaAccountLedgerEntry.findMany({ where: { accountId: account.id, direction: "CREDIT", kind: { in: ["PROVIDER_FUNDING", "USD_COLLECTION_CREDIT", "REVERSAL"] } }, orderBy: { createdAt: "desc" }, take: 100 }) : [],
    db.pagaBankDestination.findFirst({ where: { ...ownerWhere, isDefault: true }, select: { bankName: true, accountNumberLast4: true, accountHolderName: true, validatedAt: true } }),
    db.withdrawalRequest.groupBy({
      by: ["status"], where: { ...ownerWhere, currency: "NGN", status: { in: [...WITHDRAWAL_RESERVED] } }, _sum: { amount: true },
    }),
    db.withdrawalRequest.aggregate({ where: { ...ownerWhere, currency: "NGN", status: "PAID" }, _sum: { amount: true } }),
    account && db.pagaCompensationTransfer.aggregate({ where: { destinationAccountId: account.id, completedAt: { not: null } }, _sum: { amountMinor: true } }),
    account && db.pagaCompensationTransfer.aggregate({ where: { sourceAccountId: account.id, completedAt: { not: null } }, _sum: { amountMinor: true } }),
    db.compensationObligation.aggregate({
      where: {
        provider: "PAGA", currency: "NGN", simulated: false, status: "PENDING",
        OR: [{ pagaTransfer: { is: null } }, { pagaTransfer: { is: { completedAt: null } } }],
        AND: owner.kind === "user" ? { recipientId: owner.id } : { OR: [
          { project: { organisationId: owner.id } },
          { campaignCreator: { campaign: { organisationId: owner.id } } },
          { attribution: { campaignCreator: { campaign: { organisationId: owner.id } } } },
        ] },
      },
      _sum: { amount: true },
    }),
  ]);
  const reservedMinor = reserved.reduce((sum, row) => sum + minor(row._sum.amount ?? 0), BigInt(0));
  const balanceMinor = account?.lastBalanceMinor ?? null;
  const availableMinor = balanceMinor === null ? null : balanceMinor > reservedMinor ? balanceMinor - reservedMinor : BigInt(0);
  const totalInMinor = incoming?._sum.amountMinor ?? BigInt(0);
  const totalOutMinor = outgoing?._sum.amountMinor ?? BigInt(0);
  const paidOutMinor = minor(paid._sum.amount ?? 0);
  const pendingMinor = minor(pending._sum.amount ?? 0);

  const what = (o: { reference: string; milestone: { title: string; project: { title: string } } | null; campaignCreator?: { campaign: { title: string } } | null }) =>
    o.milestone ? `${o.milestone.project.title} · ${o.milestone.title}` : o.campaignCreator ? `Campaign · ${o.campaignCreator.campaign.title}` : o.reference;
  const transferStatus = (t: { completedAt: Date | null; failureReason: string | null }) => t.completedAt ? "COMPLETED" as const : t.failureReason ? "FAILED" as const : "PENDING" as const;
  const activity: WalletActivity[] = [
    ...transfersIn.map((t) => ({ id: `in-${t.id}`, at: t.completedAt ?? t.createdAt, label: "Payment received", detail: what(t.obligation), amountMinor: t.amountMinor, direction: "IN" as const, status: transferStatus(t) })),
    ...transfersOut.map((t) => ({ id: `out-${t.id}`, at: t.completedAt ?? t.createdAt, label: `Paid to ${t.obligation.recipient?.name ?? "talent"}`, detail: what(t.obligation), amountMinor: t.amountMinor, direction: "OUT" as const, status: transferStatus(t) })),
    ...deposits.map((d) => ({ id: `dep-${d.id}`, at: d.createdAt, label: d.kind === "REVERSAL" ? "Withdrawal returned" : d.kind === "USD_COLLECTION_CREDIT" ? "USD deposit (paid in NGN)" : "Deposit", detail: d.reference, amountMinor: d.amountMinor, direction: "IN" as const, status: "COMPLETED" as const })),
    ...withdrawals.map((w) => ({ id: `wd-${w.id}`, at: w.requestedAt, label: "Withdrawal to bank", detail: w.pagaBankDestination ? `${w.pagaBankDestination.bankName} ···· ${w.pagaBankDestination.accountNumberLast4}` : "Bank account", amountMinor: minor(w.amount), direction: "OUT" as const, status: w.status === "PAID" ? "COMPLETED" as const : w.status === "REJECTED" || w.status === "PAYOUT_FAILED" ? "FAILED" as const : w.status === "PENDING_REVIEW" ? "IN_REVIEW" as const : "PENDING" as const })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 100);

  return { account, balanceMinor, reservedMinor, availableMinor, totalInMinor, totalOutMinor, paidOutMinor, pendingMinor, bank, activity, hasWithdrawalInReview: reserved.some((w) => w.status === "PENDING_REVIEW") };
}

/** What still stands between this person or business and a working wallet (the setup checklist). */
export async function walletSetup(owner: WalletOwner) {
  const [verified, account, bank] = await Promise.all([
    walletOwnerVerified(owner),
    db.pagaAccount.findUnique({ where: owner.kind === "user" ? { userId: owner.id } : { organisationId: owner.id }, select: { status: true, accountNumber: true, provisioningError: true } }),
    db.pagaBankDestination.findFirst({ where: owner.kind === "user" ? { userId: owner.id, organisationId: null, isDefault: true } : { organisationId: owner.id, isDefault: true }, select: { id: true } }),
  ]);
  return { verified, walletOpen: account?.status === "ACTIVE" && Boolean(account.accountNumber), walletError: account?.provisioningError ?? null, bankLinked: Boolean(bank) };
}
