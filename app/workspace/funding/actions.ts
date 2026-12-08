"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/access";
import { walletFeatures } from "@/server/wallet";
import { db } from "@/server/db";
import { getPagaUsdCollectionStatus } from "@/server/paga";
import { ensurePagaOrganisationAccount } from "@/server/paga-accounts";
import { reportError } from "@/server/ops";
import { addSandboxFunds, linkWalletBank, refreshWalletBalance, requestWalletWithdrawal, walletBankOptions, type ActionResult } from "@/server/wallet-actions";

export async function openBusinessWallet(_state: { error?: string; success?: string }, _formData: FormData): Promise<{ error?: string; success?: string }> {
  const user = await requireUser();
  if (!(await walletFeatures(user))) return { error: "The wallet isn't switched on for this account." };
  const membership = await db.organisationMembership.findFirst({ where: { userId: user.id, role: { in: ["OWNER", "ADMIN"] } }, select: { organisationId: true } });
  if (!membership) return { error: "Only an organisation owner or administrator can manage the Paga account." };
  try {
    const account = await ensurePagaOrganisationAccount(membership.organisationId);
    revalidatePath("/workspace/funding");
    if (account.status !== "ACTIVE") return { error: account.provisioningError ?? "Paga Sandbox account setup is not enabled for this deployment yet." };
    return { success: "Paga confirmed the organisation account is active." };
  } catch (error) {
    if (error instanceof Error && error.message.includes("before business verification")) return { error: "Verify your business first (Financial verification: your identity, then CAC). The wallet opens as soon as the business is verified." };
    await reportError("paga_organisation_account_retry_failed", error, { organisationId: membership.organisationId });
    return { error: "Paga Sandbox account provisioning failed. Check the server configuration and try again." };
  }
}

export async function verifyUsdFundingRequest(_state: ActionResult, formData: FormData): Promise<ActionResult> {
  const user = await requireUser();
  if (!(await walletFeatures(user))) return { error: "The wallet isn't switched on for this account." };
  const reference = z.string().min(1).max(80).safeParse(formData.get("referenceNumber"));
  if (!reference.success) return { error: "Funding reference is invalid." };
  const membership = await db.organisationMembership.findFirst({ where: { userId: user.id, role: { in: ["OWNER", "ADMIN"] } }, select: { organisationId: true } });
  if (!membership) return { error: "Only an organisation owner or administrator can verify business funding." };
  const payment = await db.pagaUsdCollection.findFirst({
    where: { referenceNumber: reference.data, account: { organisationId: membership.organisationId } },
    select: { referenceNumber: true, status: true },
  });
  if (!payment) return { error: "That funding request was not found in this business workspace." };
  if (payment.status === "COMPLETED") return { success: "This funding request was previously recorded as complete." };

  try {
    const response = await getPagaUsdCollectionStatus(payment.referenceNumber);
    const { data } = response;
    if (String(response.statusCode) !== "0" || !data || typeof data !== "object" || Array.isArray(data)) {
      return { error: "Paga could not confirm this request yet. Try again later." };
    }
    const status = data as Record<string, unknown>;
    if ((response.referenceNumber != null && response.referenceNumber !== payment.referenceNumber)
      || (status.referenceNumber != null && status.referenceNumber !== payment.referenceNumber)) {
      return { error: "Paga returned a different funding reference. Contact Finance to reconcile this request." };
    }
    if (String(status.statusCode) === "0") {
      return { success: "Paga reports that the payment was captured. Finance needs to verify the settled naira amount before this request can be credited." };
    }
    if (String(status.statusCode) === "1") {
      return { success: "Paga reports that this payment is still pending. Contact Finance before sending any funds." };
    }
    return { error: "Paga did not confirm that this payment was captured. Contact Finance to review the request." };
  } catch (error) {
    await reportError("paga_usd_status_check_failed", error, { referenceNumber: payment.referenceNumber });
    return { error: "Could not check this funding request with Paga. Try again later." };
  }
}

// ---------------------------------------------------------------- Business wallet (DR-004)

const WALLET_PATH = "/workspace/funding";

/** The signed-in owner/admin's business, when the wallet is on for them. */
async function businessWallet(): Promise<{ userId: string; organisationId: string } | { error: string }> {
  const user = await requireUser();
  if (!(await walletFeatures(user))) return { error: "The wallet isn't switched on for this account." };
  const membership = await db.organisationMembership.findFirst({ where: { userId: user.id, role: { in: ["OWNER", "ADMIN"] } }, select: { organisationId: true }, orderBy: { createdAt: "asc" } });
  if (!membership) return { error: "Only a business owner or admin can manage the business wallet." };
  return { userId: user.id, organisationId: membership.organisationId };
}

export async function refreshBusinessBalance(_state: ActionResult, _formData: FormData): Promise<ActionResult> {
  const who = await businessWallet();
  if ("error" in who) return who;
  const result = await refreshWalletBalance({ kind: "organisation", id: who.organisationId });
  revalidatePath(WALLET_PATH);
  return { error: result.error, success: result.success };
}

export async function businessBankOptions() {
  const who = await businessWallet();
  if ("error" in who) return who;
  return walletBankOptions();
}

export async function linkBusinessBank(_state: ActionResult, formData: FormData): Promise<ActionResult> {
  const who = await businessWallet();
  if ("error" in who) return who;
  const input = z.object({ bankPublicId: z.string().uuid("Choose a bank from the list."), accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter the 10-digit account number.") }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return { error: input.error.issues[0]?.message ?? "Check the bank details." };
  const result = await linkWalletBank(who.userId, { kind: "organisation", id: who.organisationId }, input.data);
  revalidatePath(WALLET_PATH);
  return result;
}

export async function requestBusinessWithdrawal(_state: ActionResult, formData: FormData): Promise<ActionResult> {
  const who = await businessWallet();
  if ("error" in who) return who;
  const amount = Number(String(formData.get("amount") ?? "").replaceAll(",", ""));
  const result = await requestWalletWithdrawal(who.userId, { kind: "organisation", id: who.organisationId }, amount);
  revalidatePath(WALLET_PATH);
  revalidatePath("/workspace/operations/finance");
  return result;
}

export async function addBusinessTestFunds(_state: ActionResult, formData: FormData): Promise<ActionResult> {
  const who = await businessWallet();
  if ("error" in who) return who;
  const amount = Number(String(formData.get("amount") ?? "").replaceAll(",", ""));
  const result = await addSandboxFunds(who.userId, who.organisationId, amount);
  revalidatePath(WALLET_PATH);
  return result;
}
