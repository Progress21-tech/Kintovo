"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionError, issueMessage } from "@/server/action-feedback";
import { requireUser } from "@/server/access";
import { sandboxFeatures } from "@/server/finance/sandbox";
import { parseMinor } from "@/server/finance/money";
import { CollectionError, reconcileCollections, requestCollectionRefund, syncPaymentAttempt, syncRefund } from "@/server/finance/collections";
import { isRetryable, ProviderConfigError } from "@/server/finance/provider-http";

/** Stage 5B sandbox: finance staff manage Paystack collections, refunds and reconciliation. */
const PATH = "/workspace/operations/collections";

async function requireFinance() {
  const user = await requireUser();
  if (!["ADMIN", "FINANCE"].includes(user.platformRole)) redirect("/workspace");
  if (!sandboxFeatures().paystack) return actionError("Paystack sandbox isn't enabled in this environment.");
  return user;
}

function providerMessage(error: unknown) {
  if (error instanceof CollectionError) return error.message;
  if (isRetryable(error)) return "Paystack didn't respond. Try again shortly.";
  if (error instanceof ProviderConfigError) return "Paystack sandbox isn't configured in this environment.";
  return null;
}

export async function syncAttemptAction(formData: FormData) {
  await requireFinance();
  const id = z.string().min(1).safeParse(formData.get("attemptId"));
  if (!id.success) return actionError("This payment could not be found. Refresh the page and try again.");
  let failure: string | null = null;
  try { await syncPaymentAttempt(id.data); } catch (error) { failure = providerMessage(error); if (!failure) throw error; }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}

export async function refundAction(formData: FormData) {
  const user = await requireFinance();
  const input = z.object({
    fundingId: z.string().min(1),
    idempotencyKey: z.string().regex(/^[A-Za-z0-9-]{16,80}$/),
    amount: z.string().trim().max(20).optional(),
    reason: z.string().trim().min(8, "Give a reason of at least 8 characters.").max(300),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "This refund could not be prepared. Refresh the page and try again."));
  let amountMinor: bigint | undefined;
  if (input.data.amount) {
    try { amountMinor = parseMinor(input.data.amount, "NGN"); } catch { amountMinor = BigInt(-1); }
    if (amountMinor <= BigInt(0)) return actionError("Enter the refund amount in naira, for example 2500 or 2500.50, or leave it empty to refund the rest.");
  }
  let failure: string | null = null;
  try {
    await requestCollectionRefund(input.data.fundingId, { idempotencyKey: `staff:${input.data.idempotencyKey}`, actorId: user.id, reason: input.data.reason, amountMinor });
  } catch (error) { failure = providerMessage(error); if (!failure) throw error; }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}

export async function syncRefundAction(formData: FormData) {
  await requireFinance();
  const id = z.string().min(1).safeParse(formData.get("refundId"));
  if (!id.success) return actionError("This refund could not be found. Refresh the page and try again.");
  let failure: string | null = null;
  try { await syncRefund(id.data); } catch (error) { failure = providerMessage(error); if (!failure) throw error; }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}

export async function reconcileAction() {
  await requireFinance();
  let failure: string | null = null;
  try {
    await reconcileCollections({ from: new Date(Date.now() - 7 * 86_400_000), to: new Date() });
  } catch (error) { failure = providerMessage(error); if (!failure) throw error; }
  if (failure) return actionError(failure);
  revalidatePath(PATH);
}
