"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { reportError } from "@/server/ops";
import { ensurePagaUserAccount } from "@/server/paga-accounts";
import { walletFeatures } from "@/server/wallet";
import { linkWalletBank, refreshWalletBalance, requestWalletWithdrawal, walletBankOptions, type ActionResult } from "@/server/wallet-actions";

/** Specialist and Creator wallet actions (DR-004). The rules live in src/server/wallet-actions.ts. */
const PATH = "/workspace/earnings";

async function talent(): Promise<{ id: string } | { error: string }> {
  const user = await requireUser();
  if (!(await walletFeatures(user))) return { error: "The wallet isn't switched on for this account." };
  const [specialist, creator] = await Promise.all([
    db.professionalProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
    db.creatorProfile.findUnique({ where: { userId: user.id }, select: { id: true } }),
  ]);
  if (!specialist && !creator) return { error: "The wallet is for Specialist and Creator accounts." };
  return { id: user.id };
}

export async function openTalentWallet(_state: ActionResult, _formData: FormData): Promise<ActionResult> {
  const who = await talent();
  if ("error" in who) return who;
  try {
    const account = await ensurePagaUserAccount(who.id);
    revalidatePath(PATH);
    if (account.status !== "ACTIVE" || !account.accountNumber) return { error: account.provisioningError ? `Paga hasn't opened the wallet yet: ${account.provisioningError}` : "Paga hasn't confirmed your wallet yet. Try again in a minute." };
    return { success: "Your wallet is open." };
  } catch (error) {
    if (error instanceof Error && error.message.includes("before identity verification")) return { error: "Verify your identity first. Your wallet opens as soon as you're verified." };
    await reportError("talent_wallet_open_failed", error, { userId: who.id });
    return { error: "The wallet couldn't be opened right now. Try again shortly." };
  }
}

export async function refreshTalentBalance(_state: ActionResult, _formData: FormData): Promise<ActionResult> {
  const who = await talent();
  if ("error" in who) return who;
  const result = await refreshWalletBalance({ kind: "user", id: who.id });
  revalidatePath(PATH);
  return { error: result.error, success: result.success };
}

export async function talentBankOptions() {
  const who = await talent();
  if ("error" in who) return who;
  return walletBankOptions();
}

export async function linkTalentBank(_state: ActionResult, formData: FormData): Promise<ActionResult> {
  const who = await talent();
  if ("error" in who) return who;
  const input = z.object({ bankPublicId: z.string().uuid("Choose a bank from the list."), accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter the 10-digit account number.") }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return { error: input.error.issues[0]?.message ?? "Check the bank details." };
  const result = await linkWalletBank(who.id, { kind: "user", id: who.id }, input.data);
  revalidatePath(PATH);
  return result;
}

export async function requestTalentWithdrawal(_state: ActionResult, formData: FormData): Promise<ActionResult> {
  const who = await talent();
  if ("error" in who) return who;
  const amount = Number(String(formData.get("amount") ?? "").replaceAll(",", ""));
  const result = await requestWalletWithdrawal(who.id, { kind: "user", id: who.id }, amount);
  revalidatePath(PATH);
  revalidatePath("/workspace/operations/finance");
  return result;
}
