"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { actionError, issueMessage } from "@/server/action-feedback";
import { requireUser } from "@/server/access";
import { KycError, reviewVerification } from "@/server/finance/kyc";

/** Stage 5B: platform admins decide financial verifications sent to review. */
export async function decideVerificationAction(formData: FormData) {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN") redirect("/workspace");
  const input = z.object({
    verificationId: z.string().min(1),
    decision: z.enum(["VERIFIED", "RESTRICTED", "REJECTED", "NOT_STARTED"]),
    note: z.string().trim().min(5, "Add a short reason for the decision.").max(500),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "This verification could not be found. Refresh the page and try again."));
  let failure: string | null = null;
  try {
    await reviewVerification(input.data.verificationId, user.id, input.data.decision, input.data.note);
  } catch (error) {
    if (error instanceof KycError) failure = error.message;
    else throw error;
  }
  if (failure) return actionError(failure);
  revalidatePath("/workspace/operations/verification");
}
