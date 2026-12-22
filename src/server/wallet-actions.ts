import { beneficiaryError, verifiedBeneficiary } from "@/server/wallet-beneficiary";
import { randomBytes } from "node:crypto";
import { db } from "@/server/db";
import { getPagaBanks, getPagaSubsidiaryAccountBalance, topUpPagaSubsidiaryAccount, validatePagaBankAccount } from "@/server/paga";
import { encryptPagaBankAccountNumber } from "@/server/paga-bank-vault";
import { ngnToMinor } from "@/server/paga-payouts";
import { reportError } from "@/server/ops";
import { isProductionDeployment, productionSandboxEnabled } from "@/server/finance/escrow-provider";
import type { WalletOwner } from "@/server/wallet";

/**
 * Wallet money actions shared by the Specialist/Creator wallet and the business wallet (DR-004).
 * Every withdrawal is reviewed by Finance after a 24-hour hold and paid only to the owner's own
 * Paga-validated bank account; the owner's balance is reserved until Paga confirms the result.
 */
export type ActionResult = { error?: string; success?: string };
export const WITHDRAWAL_REVIEW_DELAY_MS = 24 * 60 * 60 * 1000;

const ownerAccount = (owner: WalletOwner) => db.pagaAccount.findUnique({ where: owner.kind === "user" ? { userId: owner.id } : { organisationId: owner.id } });
const ownerScope = (owner: WalletOwner) => owner.kind === "user" ? { userId: owner.id, organisationId: null } : { organisationId: owner.id };
const ref = (prefix: string) => `${prefix}${randomBytes(12).toString("hex")}`;

/** Paga's current balance for this wallet, saved as the latest snapshot. */
export async function refreshWalletBalance(owner: WalletOwner): Promise<ActionResult & { balanceMinor?: bigint }> {
  const account = await ownerAccount(owner);
  if (!account || account.status !== "ACTIVE") return { error: "Open your wallet first." };
  try {
    const result = await getPagaSubsidiaryAccountBalance(account.accountReference, ref("KNTBAL"));
    if (String(result.statusCode) !== "0") return { error: "Paga couldn't confirm the balance right now. Try again shortly." };
    const balanceMinor = ngnToMinor(result.balance as number | undefined);
    if (balanceMinor === null) return { error: "Paga returned an unreadable balance. Try again shortly." };
    await db.pagaAccount.update({ where: { id: account.id }, data: { lastBalanceMinor: balanceMinor, lastBalanceSyncedAt: new Date() } });
    return { success: "Balance updated.", balanceMinor };
  } catch (error) {
    await reportError("wallet_balance_refresh_failed", error, { ownerKind: owner.kind, ownerId: owner.id });
    return { error: "Paga didn't respond. Try again shortly." };
  }
}

/** The banks Paga can pay out to. */
export async function walletBankOptions(): Promise<{ banks: { uuid: string; name: string }[] } | { error: string }> {
  try {
    const result = await getPagaBanks(ref("KNTBANK"));
    if (String(result.responseCode) !== "0" || !Array.isArray(result.banks)) return { error: "Paga couldn't return the bank list. Try again." };
    const banks = result.banks.flatMap((item) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) return [];
      const bank = item as Record<string, unknown>;
      return typeof bank.uuid === "string" && typeof bank.name === "string" ? [{ uuid: bank.uuid, name: bank.name }] : [];
    }).sort((a, b) => a.name.localeCompare(b.name));
    return { banks };
  } catch (error) {
    await reportError("wallet_bank_list_failed", error);
    return { error: "The bank list is unavailable right now. Try again shortly." };
  }
}

/**
 * Validates a Nigerian bank account with Paga and makes it this wallet's withdrawal account.
 * The full number is encrypted; only the last four digits are shown. Finance sees the bank's
 * account-holder name when reviewing each withdrawal.
 */
export async function linkWalletBank(actorId: string, owner: WalletOwner, input: { bankPublicId: string; accountNumber: string }): Promise<ActionResult> {
  if (!/^\d{10}$/.test(input.accountNumber)) return { error: "Enter the 10-digit account number." };
  const account = await ownerAccount(owner);
  if (account?.status !== "ACTIVE") return { error: "Open your wallet before adding a bank account." };
  try {
    const options = await walletBankOptions();
    const bank = "banks" in options ? options.banks.find((b) => b.uuid === input.bankPublicId) : undefined;
    if (!bank) return { error: "Choose a bank from the list." };
    const validation = await validatePagaBankAccount({ referenceNumber: ref("KNTVAL"), amountNgn: "100.00", bankPublicId: input.bankPublicId, accountNumber: input.accountNumber });
    const holder = typeof validation.destinationAccountHolderNameAtBank === "string" ? validation.destinationAccountHolderNameAtBank.trim() : "";
    if (Number(validation.responseCode) !== 0 || !holder) return { error: typeof validation.message === "string" ? validation.message : "The bank couldn't confirm that account. Check the number and bank." };
    if (!(await verifiedBeneficiary(owner, holder))) return { error: beneficiaryError };
    const encrypted = encryptPagaBankAccountNumber(input.accountNumber);
    const last4 = input.accountNumber.slice(-4);
    const scope = ownerScope(owner);
    await db.$transaction(async (tx) => {
      await tx.pagaBankDestination.updateMany({ where: { ...scope, isDefault: true }, data: { isDefault: false } });
      const reusable = await tx.pagaBankDestination.findFirst({ where: { ...scope, bankPublicId: input.bankPublicId, accountNumberLast4: last4, payouts: { none: {} }, withdrawalRequests: { none: {} } } });
      if (reusable) await tx.pagaBankDestination.update({ where: { id: reusable.id }, data: { bankName: bank.name, accountNumberCipher: encrypted, accountHolderName: holder.slice(0, 200), validatedAt: new Date(), isDefault: true } });
      else await tx.pagaBankDestination.create({ data: { userId: actorId, organisationId: owner.kind === "organisation" ? owner.id : null, bankPublicId: input.bankPublicId, bankName: bank.name, accountNumberCipher: encrypted, accountNumberLast4: last4, accountHolderName: holder.slice(0, 200), validatedAt: new Date(), isDefault: true } });
      await tx.auditLog.create({ data: { actorId, action: "PAGA_BANK_DESTINATION_VALIDATED", entityType: owner.kind === "user" ? "User" : "Organisation", entityId: owner.id, metadata: { bankName: bank.name, accountNumberLast4: last4 } } });
    });
    return { success: `Bank account added: ${bank.name} ···· ${last4} (${holder}).` };
  } catch (error) {
    await reportError("wallet_bank_link_failed", error, { ownerKind: owner.kind, ownerId: owner.id });
    return { error: error instanceof Error && error.message.includes("PAGA_BANK_ENCRYPTION_KEY") ? "Bank accounts can't be saved yet: the server's encryption key isn't set." : "The bank account couldn't be checked right now. Try again shortly." };
  }
}

/** Requests a withdrawal to the wallet's bank account; Finance reviews it after a 24-hour hold. */
export async function requestWalletWithdrawal(actorId: string, owner: WalletOwner, amount: number): Promise<ActionResult> {
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 2_147_483_647) return { error: "Enter a whole naira amount greater than zero." };
  const [account, bank] = await Promise.all([ownerAccount(owner), db.pagaBankDestination.findFirst({ where: { ...ownerScope(owner), isDefault: true }, select: { id: true, accountHolderName: true } })]);
  if (!account || account.status !== "ACTIVE") return { error: "Open your wallet first." };
  if (!bank) return { error: "Add a bank account before withdrawing." };
  if (!(await verifiedBeneficiary(owner, bank.accountHolderName))) return { error: beneficiaryError };
  const balance = await refreshWalletBalance(owner);
  if (balance.error || balance.balanceMinor === undefined) return { error: balance.error ?? "Paga couldn't confirm your balance." };
  try {
    await db.$transaction(async (tx) => {
      const existing = await tx.withdrawalRequest.findMany({ where: { ...ownerScope(owner), currency: "NGN", status: { in: ["PENDING_REVIEW", "APPROVED", "PROCESSING"] } }, select: { amount: true } });
      const reservedMinor = existing.reduce((s, w) => s + BigInt(w.amount) * BigInt(100), BigInt(0));
      if (BigInt(amount) * BigInt(100) > balance.balanceMinor! - reservedMinor) throw new Error("INSUFFICIENT_AVAILABLE_BALANCE");
      const requestedAt = new Date();
      const request = await tx.withdrawalRequest.create({ data: { userId: actorId, organisationId: owner.kind === "organisation" ? owner.id : null, amount, currency: "NGN", pagaBankDestinationId: bank.id, requestedAt, reviewAfter: new Date(requestedAt.getTime() + WITHDRAWAL_REVIEW_DELAY_MS) } });
      await tx.auditLog.create({ data: { actorId, action: "WITHDRAWAL_REQUESTED", entityType: "WithdrawalRequest", entityId: request.id, metadata: { amount, currency: "NGN", wallet: owner.kind } } });
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Error && error.message === "INSUFFICIENT_AVAILABLE_BALANCE") return { error: "That's more than your available balance (after withdrawals already in progress)." };
    await reportError("wallet_withdrawal_request_failed", error, { ownerKind: owner.kind, ownerId: owner.id });
    return { error: "The withdrawal couldn't be requested. Try again shortly." };
  }
  return { success: `Withdrawal of NGN ${amount.toLocaleString("en-NG")} requested. Finance reviews it after 24 hours; the amount is held until it's paid.` };
}

/**
 * Sandbox only: adds test money to a business wallet (a Paga top-up from Kintovo's sandbox
 * merchant balance), so the flow can be tested without a real bank transfer. Refused for live.
 */
export async function addSandboxFunds(actorId: string, organisationId: string, amount: number): Promise<ActionResult> {
  if (process.env.PAGA_ENVIRONMENT !== "sandbox") return { error: "Test funds are only available in the sandbox." };
  if (isProductionDeployment() && !productionSandboxEnabled()) return { error: "Test funds are only available in the sandbox." };
  if (!Number.isSafeInteger(amount) || amount < 100 || amount > 10_000_000) return { error: "Enter between NGN 100 and NGN 10,000,000." };
  const account = await ownerAccount({ kind: "organisation", id: organisationId });
  if (!account || account.status !== "ACTIVE") return { error: "Open the business wallet first." };
  try {
    const reference = ref("KNTTEST");
    const result = await topUpPagaSubsidiaryAccount({ accountReference: account.accountReference, referenceNumber: reference, amountNgn: amount.toFixed(2), narration: "Sandbox test funds" });
    if (String(result.statusCode) !== "0") return { error: typeof result.statusMessage === "string" ? `Paga didn't add the test funds: ${result.statusMessage}` : "Paga didn't add the test funds." };
    await db.auditLog.create({ data: { actorId, action: "WALLET_SANDBOX_FUNDS_ADDED", entityType: "Organisation", entityId: organisationId, metadata: { amount, reference } } });
    await refreshWalletBalance({ kind: "organisation", id: organisationId });
    return { success: `NGN ${amount.toLocaleString("en-NG")} of test funds added.` };
  } catch (error) {
    await reportError("wallet_sandbox_funds_failed", error, { organisationId });
    return { error: "Paga didn't respond. Try again shortly." };
  }
}
