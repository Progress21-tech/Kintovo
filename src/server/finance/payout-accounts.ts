import { db } from "@/server/db";
import { financialPermission } from "@/server/finance/verification";
import { matchesVerifiedName } from "@/server/finance/kyc";
import { paystackSandbox } from "@/server/finance/paystack";
import { isRetryable } from "@/server/finance/provider-http";
import { consumeRateLimit, rateLimitKey } from "@/server/rate-limit";

/**
 * Professional payout accounts at the payment processor (Stage 5B, Paystack sandbox).
 *
 * - Needs individual KYC that allows changing bank details (DR-002 decision 7).
 * - The bank account is resolved through the processor; the bank's account name must match the
 *   name on the person's VERIFIED ID (kept as keyed word hashes), never the editable profile name
 *   (audit H4). Otherwise the account goes to manual review and can't receive payments.
 * - On a mismatch the bank's name is neither stored nor shown, and lookups are rate-limited, so
 *   this can't be used to find out who owns an account (audit H6).
 * - Only the bank code, the last four digits and (when it matched) the bank's account name are
 *   stored. The full account number is sent to the processor and never persisted.
 * - A name mismatch goes to Finance or Admin review (audit M16, reviewPayoutAccount). The subaccount
 *   is created straight away, under a neutral name, so an approval can activate it without the
 *   account number being stored; until approved it is never used (only ACTIVE accounts receive).
 * - A Paystack subaccount is created only when PAYSTACK_SUBACCOUNTS_ENABLED=true. Paystack's
 *   eligibility rules for individual (unregistered) professionals are NOT confirmed (docs/finance/24
 *   §6); until they are, subaccounts are a sandbox experiment, not a product promise.
 */
export class PayoutAccountError extends Error {
  constructor(message: string) { super(message); this.name = "PayoutAccountError"; }
}

/** Bank-account lookups allowed per person per day. */
export const PAYOUT_LOOKUPS_PER_DAY = 5;

export async function registerPayoutAccount(userId: string, input: { bankCode: string; accountNumber: string }, env: NodeJS.ProcessEnv = process.env) {
  if (!/^\d{10}$/.test(input.accountNumber)) throw new PayoutAccountError("Enter the 10-digit account number (NUBAN).");
  if (!/^\d{3,6}$/.test(input.bankCode)) throw new PayoutAccountError("Choose a bank from the list.");
  const verification = await db.financialVerification.findUnique({ where: { userId_kind: { userId, kind: "INDIVIDUAL_KYC" } } });
  if (financialPermission("CHANGE_BANK_DETAILS", verification) !== "ALLOWED") throw new PayoutAccountError("Complete identity verification before adding a bank account.");
  if (!(await consumeRateLimit(rateLimitKey("payout-account-lookup", userId), PAYOUT_LOOKUPS_PER_DAY, 24 * 60 * 60))) throw new PayoutAccountError("Too many bank account checks today. Please try again tomorrow.");
  const client = paystackSandbox();
  let accountName: string;
  try {
    ({ accountName } = await client.resolveBankAccount(input));
  } catch (error) {
    if (isRetryable(error)) throw new PayoutAccountError("The bank check is unavailable. Please try again shortly.");
    throw new PayoutAccountError("The bank could not confirm this account. Check the number and bank.");
  }
  const nameMatched = matchesVerifiedName(verification?.verifiedNameTokens ?? [], accountName);
  const last4 = input.accountNumber.slice(-4);
  const base = { userId, provider: "PAYSTACK", environment: "SANDBOX" as const, bankCode: input.bankCode, accountLast4: last4, nameMatched };
  if (!nameMatched) {
    // The bank's name for someone else's account is never kept or shown (audit H6). The
    // subaccount (if enabled) is registered under a neutral name and stays unused unless a
    // reviewer approves the account (M16); a provider failure here just means no subaccount.
    let reviewSubaccount: string | null = null;
    if (env.PAYSTACK_SUBACCOUNTS_ENABLED === "true") {
      try {
        ({ subaccountCode: reviewSubaccount } = await client.createSubaccount({ businessName: `Kintovo payout ${input.bankCode}-${last4}`, bankCode: input.bankCode, accountNumber: input.accountNumber, description: "Kintovo professional payout (in review)" }));
      } catch (error) {
        if (!(error instanceof Error)) throw error;
      }
    }
    const row = await db.payoutAccount.create({ data: { ...base, accountName: "", subaccountCode: reviewSubaccount, status: "REQUIRES_REVIEW" } });
    await db.auditLog.create({ data: { actorId: userId, action: "PAYOUT_ACCOUNT_NAME_MISMATCH", entityType: "PayoutAccount", entityId: row.id, metadata: { bankCode: input.bankCode, last4, subaccount: Boolean(reviewSubaccount) } } });
    return row;
  }
  let subaccountCode: string | null = null;
  if (env.PAYSTACK_SUBACCOUNTS_ENABLED === "true") {
    try {
      ({ subaccountCode } = await client.createSubaccount({ businessName: accountName, bankCode: input.bankCode, accountNumber: input.accountNumber, description: "Kintovo professional payout" }));
    } catch (error) {
      if (isRetryable(error)) throw new PayoutAccountError("The payment provider is unavailable. Please try again shortly.");
      throw new PayoutAccountError("The payment provider did not accept this payout account.");
    }
  }
  const now = new Date();
  return db.$transaction(async (tx) => {
    // One active payout account per provider: a new one replaces the old.
    await tx.payoutAccount.updateMany({ where: { userId, provider: "PAYSTACK", status: "ACTIVE" }, data: { status: "DISABLED", disabledAt: now } });
    const row = await tx.payoutAccount.create({ data: { ...base, accountName: accountName.slice(0, 120), subaccountCode, status: subaccountCode ? "ACTIVE" : "PENDING", verifiedAt: subaccountCode ? now : null } });
    if (subaccountCode && verification) await tx.financialVerification.update({ where: { id: verification.id }, data: { bankAccountVerifiedAt: now, bankAccountReference: row.id } });
    await tx.auditLog.create({ data: { actorId: userId, action: "PAYOUT_ACCOUNT_REGISTERED", entityType: "PayoutAccount", entityId: row.id, metadata: { bankCode: input.bankCode, last4, subaccount: Boolean(subaccountCode), environment: "SANDBOX" } } });
    return row;
  });
}

/**
 * Finance or Admin decision on a payout account whose bank name didn't match the verified ID
 * (audit M16). The reviewer can't see the bank's name (H6), so the decision rests on evidence the
 * professional provides outside Kintovo (for example a bank statement), recorded in the reason.
 * - Approve: the account becomes ACTIVE if it has a subaccount (it replaces the previous active
 *   one), otherwise PENDING; the person's bank account counts as verified only when ACTIVE.
 * - Reject: the account is DISABLED and is never used.
 * Nobody reviews their own account, and the person must still be allowed to change bank details.
 */
export async function reviewPayoutAccount(accountId: string, reviewerId: string, decision: "APPROVE" | "REJECT", note: string, now = new Date()) {
  const reviewer = await db.user.findUniqueOrThrow({ where: { id: reviewerId }, select: { platformRole: true } });
  if (reviewer.platformRole !== "ADMIN" && reviewer.platformRole !== "FINANCE") throw new PayoutAccountError("Only Finance or a platform admin can review payout accounts.");
  if (note.trim().length < 5) throw new PayoutAccountError("Add a short reason for the decision.");
  return db.$transaction(async (tx) => {
    const account = await tx.payoutAccount.findUnique({ where: { id: accountId } });
    if (!account) throw new PayoutAccountError("This payout account could not be found.");
    if (account.userId === reviewerId) throw new PayoutAccountError("You can't review your own payout account.");
    if (account.status !== "REQUIRES_REVIEW") throw new PayoutAccountError("This payout account is no longer awaiting review.");
    let status: "ACTIVE" | "PENDING" | "DISABLED" = "DISABLED";
    let verification: Awaited<ReturnType<typeof tx.financialVerification.findUnique>> = null;
    if (decision === "APPROVE") {
      verification = await tx.financialVerification.findUnique({ where: { userId_kind: { userId: account.userId, kind: "INDIVIDUAL_KYC" } } });
      if (financialPermission("CHANGE_BANK_DETAILS", verification) !== "ALLOWED") throw new PayoutAccountError("The person's identity verification no longer allows bank changes. Resolve that first.");
      status = account.subaccountCode ? "ACTIVE" : "PENDING";
      if (status === "ACTIVE") await tx.payoutAccount.updateMany({ where: { userId: account.userId, provider: account.provider, status: "ACTIVE", id: { not: account.id } }, data: { status: "DISABLED", disabledAt: now } });
    }
    // Guarded on the status, so two reviewers deciding at once can't both apply a decision.
    const claimed = await tx.payoutAccount.updateMany({ where: { id: account.id, status: "REQUIRES_REVIEW" }, data: status === "DISABLED" ? { status, disabledAt: now } : { status, verifiedAt: status === "ACTIVE" ? now : null } });
    if (claimed.count !== 1) throw new PayoutAccountError("This payout account was decided by someone else. Refresh the page.");
    if (status === "ACTIVE" && verification) await tx.financialVerification.update({ where: { id: verification.id }, data: { bankAccountVerifiedAt: now, bankAccountReference: account.id } });
    await tx.auditLog.create({ data: { actorId: reviewerId, action: "PAYOUT_ACCOUNT_REVIEW_DECISION", entityType: "PayoutAccount", entityId: account.id, metadata: { decision, status, note: note.trim().slice(0, 500), ownerId: account.userId } } });
    return tx.payoutAccount.findUniqueOrThrow({ where: { id: account.id } });
  });
}

/** The payout-account review queue (oldest first). No bank names exist to show (audit H6). */
export async function payoutAccountsAwaitingReview(limit = 100) {
  return db.payoutAccount.findMany({
    where: { status: "REQUIRES_REVIEW" }, orderBy: { createdAt: "asc" }, take: limit,
    select: { id: true, userId: true, provider: true, environment: true, bankCode: true, accountLast4: true, subaccountCode: true, createdAt: true, user: { select: { name: true, email: true } } },
  });
}
