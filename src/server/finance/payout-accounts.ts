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
    // The bank's name for someone else's account is never kept or shown (audit H6).
    const row = await db.payoutAccount.create({ data: { ...base, accountName: "", status: "REQUIRES_REVIEW" } });
    await db.auditLog.create({ data: { actorId: userId, action: "PAYOUT_ACCOUNT_NAME_MISMATCH", entityType: "PayoutAccount", entityId: row.id, metadata: { bankCode: input.bankCode, last4 } } });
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
