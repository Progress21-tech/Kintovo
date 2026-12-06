"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionError, issueMessage } from "@/server/action-feedback";
import { requireUser } from "@/server/access";
import { PayoutAccountError, reviewPayoutAccount } from "@/server/finance/payout-accounts";
import { sandboxFeatures } from "@/server/finance/sandbox";

/** Audit M16: Finance or Admin approve or reject a payout account whose bank name didn't match. */
export async function decidePayoutAccountAction(formData: FormData) {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN" && user.platformRole !== "FINANCE") redirect("/workspace");
  if (!sandboxFeatures(user).paystack) return actionError("Payout accounts aren't available in this environment.");
  const input = z.object({
    accountId: z.string().min(1),
    decision: z.enum(["APPROVE", "REJECT"]),
    note: z.string().trim().min(5, "Add a short reason for the decision.").max(500),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "This payout account could not be found. Refresh the page and try again."));
  let failure: string | null = null;
  try {
    await reviewPayoutAccount(input.data.accountId, user.id, input.data.decision, input.data.note);
  } catch (error) {
    if (error instanceof PayoutAccountError) failure = error.message;
    else throw error;
  }
  if (failure) return actionError(failure);
  revalidatePath("/workspace/operations/payout-accounts");
}
