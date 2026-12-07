"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { actionError, issueMessage } from "@/server/action-feedback";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { sandboxFeatures } from "@/server/finance/sandbox";
import { applyLivenessSession, KycError, submitBusinessVerification, submitIdentityWithSelfie } from "@/server/finance/kyc";
import { PayoutAccountError, registerPayoutAccount } from "@/server/finance/payout-accounts";
import { ProviderConfigError } from "@/server/finance/provider-http";

/**
 * Stage 5B sandbox: financial verification screens. Every action re-checks that the sandbox
 * feature is on (never in production). Identity numbers and bank account numbers are passed to
 * the provider once and never stored (docs/finance/24 §4).
 */
const PATH = "/workspace/verification";

/** A message the user can act on, or null for an unexpected error (which is reported). */
function knownMessage(error: unknown) {
  if (error instanceof KycError || error instanceof PayoutAccountError) return error.message;
  if (error instanceof ProviderConfigError) return "Verification isn't available right now. Please try again later.";
  return null;
}

export async function submitIdentityAction(formData: FormData) {
  const user = await requireUser();
  if (!sandboxFeatures(user).prembly) return actionError("Identity verification isn't available yet.");
  const input = z.object({
    idType: z.enum(["BVN", "NIN"]),
    idNumber: z.string().trim().regex(/^\d{11}$/, "Enter the 11-digit number."),
    selfie: z.string().min(1, "Take a selfie first.").max(2_000_000, "That photo is too large. Take another one.").startsWith("data:image/", "Take a selfie first."),
    consent: z.literal("on"),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Check the details and try again."));
  let failure: string | null = null;
  try {
    await submitIdentityWithSelfie(user.id, { idType: input.data.idType, idNumber: input.data.idNumber, image: input.data.selfie });
  } catch (error) {
    failure = knownMessage(error);
    if (!failure) throw error;
  }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}

export async function confirmLivenessAction(formData: FormData) {
  const user = await requireUser();
  if (!sandboxFeatures(user).prembly) return actionError("Identity verification isn't available yet.");
  const input = z.object({ sessionId: z.string().trim().regex(/^[A-Za-z0-9_-]{6,100}$/, "Enter the session ID shown when the check finished.") }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Enter the session ID."));
  const verification = await db.financialVerification.findUnique({ where: { userId_kind: { userId: user.id, kind: "INDIVIDUAL_KYC" } }, select: { id: true } });
  if (!verification) return actionError("Start with your BVN or NIN first.");
  let failure: string | null = null;
  try {
    const result = await applyLivenessSession(input.data.sessionId, verification.id);
    if (result.outcome === "UNAVAILABLE") failure = "The verification service didn't respond. Please try again shortly.";
  } catch (error) {
    failure = knownMessage(error) ?? (error instanceof Error && /404|not found/i.test(error.message) ? "That session wasn't found. Check the ID and try again." : null);
    if (!failure) throw error;
  }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}

export async function registerPayoutAction(formData: FormData) {
  const user = await requireUser();
  if (!sandboxFeatures(user).paystack) return actionError("Payout accounts aren't available yet.");
  const input = z.object({
    bankCode: z.string().regex(/^\d{3,6}$/, "Choose your bank."),
    accountNumber: z.string().trim().regex(/^\d{10}$/, "Enter your 10-digit account number."),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Check the bank details and try again."));
  let failure: string | null = null;
  try {
    await registerPayoutAccount(user.id, input.data);
  } catch (error) {
    failure = knownMessage(error);
    if (!failure) throw error;
  }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}

export async function verifyBusinessAction(formData: FormData) {
  const user = await requireUser();
  if (!sandboxFeatures(user).prembly) return actionError("Business verification isn't available yet.");
  const input = z.object({
    organisationId: z.string().min(1),
    rcNumber: z.string().trim().regex(/^[A-Za-z0-9]{1,20}$/, "Enter the RC or BN number without spaces."),
    companyType: z.enum(["RC", "BN", "IT", "LP", "LLP"]),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "This business could not be found. Refresh the page and try again."));
  let failure: string | null = null;
  try {
    await submitBusinessVerification(input.data.organisationId, user.id, { rcNumber: input.data.rcNumber, companyType: input.data.companyType });
  } catch (error) {
    failure = knownMessage(error);
    if (!failure) throw error;
  }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}
