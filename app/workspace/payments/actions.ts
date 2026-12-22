"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionError } from "@/server/action-feedback";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { sandboxFeatures } from "@/server/finance/sandbox";
import { CollectionError, initiateCollection, syncPaymentAttempt } from "@/server/finance/collections";
import { isRetryable, ProviderConfigError } from "@/server/finance/provider-http";

/**
 * Stage 5B sandbox: a business pays an approved (DUE) milestone through Paystack's hosted
 * checkout. Pay-after-approval only; escrow milestones are refused by the collection service.
 * Only owners, admins or members allowed to approve spend can pay.
 */
async function payableFunding(userId: string, fundingId: string) {
  const funding = await db.milestoneFunding.findUnique({ where: { id: fundingId }, select: { id: true, organisationId: true } });
  if (!funding) return null;
  const member = await db.organisationMembership.findFirst({ where: { organisationId: funding.organisationId, userId, OR: [{ role: { in: ["OWNER", "ADMIN"] } }, { canApproveSpend: true }] }, select: { id: true } });
  return member ? funding : null;
}

export async function payMilestoneAction(formData: FormData) {
  const user = await requireUser();
  if (!sandboxFeatures(user).paystack) return actionError("Milestone payments aren't available yet.");
  const id = z.string().min(1).safeParse(formData.get("fundingId"));
  if (!id.success) return actionError("This payment could not be found. Refresh the page and try again.");
  const funding = await payableFunding(user.id, id.data);
  if (!funding) return actionError("You don't have permission to pay for this business.");
  const base = (process.env.AUTH_URL ?? "").replace(/\/+$/, "");
  let url: string | null = null;
  let failure: string | null = null;
  try {
    const result = await initiateCollection(funding.id, { id: user.id, email: user.email }, { callbackUrl: base.startsWith("https://") || base.startsWith("http://localhost") ? `${base}/workspace/payments/return` : undefined });
    url = result.authorizationUrl;
    if (!url) failure = "This payment was already started. Use \"Check payment status\" below.";
  } catch (error) {
    if (error instanceof CollectionError) failure = error.message;
    else if (error instanceof ProviderConfigError) failure = "Payments aren't available right now.";
    else throw error;
  }
  if (failure || !url) return actionError(failure ?? "The payment could not be started.");
  redirect(url);
}

export async function checkPaymentAction(formData: FormData) {
  const user = await requireUser();
  if (!sandboxFeatures(user).paystack) return actionError("Milestone payments aren't available yet.");
  const id = z.string().min(1).safeParse(formData.get("attemptId"));
  if (!id.success) return actionError("This payment could not be found. Refresh the page and try again.");
  const attempt = await db.paymentAttempt.findUnique({ where: { id: id.data }, select: { id: true, fundingId: true } });
  if (!attempt || !(await payableFunding(user.id, attempt.fundingId))) return actionError("This payment could not be found.");
  let failure: string | null = null;
  try {
    await syncPaymentAttempt(attempt.id);
  } catch (error) {
    if (error instanceof CollectionError) failure = error.message;
    else if (isRetryable(error)) failure = "The payment provider didn't respond. Please try again shortly.";
    else if (error instanceof ProviderConfigError) failure = "Payments aren't available right now.";
    else throw error;
  }
  if (failure) return actionError(failure);
  revalidatePath("/workspace/payments");
}
