"use server";

import { revalidatePath } from "next/cache";
import { actionError, issueMessage } from "@/server/action-feedback";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";

const settingKeys = ["CAMPAIGNS_ENABLED", "MANUAL_ATTRIBUTION_ENABLED", "NEW_PROJECTS_ENABLED"] as const;

export async function updatePlatformSetting(formData: FormData) {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN") redirect("/workspace");
  const parsed = z.object({ key: z.enum(settingKeys), enabled: z.enum(["true", "false"]) }).safeParse({ key: formData.get("key"), enabled: formData.get("enabled") });
  if (!parsed.success) return actionError(issueMessage(parsed.error, "Choose a valid setting."));
  await db.$transaction([
    db.platformSetting.upsert({ where: { key: parsed.data.key }, create: { key: parsed.data.key, value: parsed.data.enabled === "true", updatedById: user.id }, update: { value: parsed.data.enabled === "true", updatedById: user.id } }),
    db.auditLog.create({ data: { actorId: user.id, action: "PLATFORM_SETTING_UPDATED", entityType: "PlatformSetting", entityId: parsed.data.key, metadata: { enabled: parsed.data.enabled === "true" } } }),
  ]);
  revalidatePath("/workspace/operations/settings");
  revalidatePath("/workspace/campaigns");
}

export async function saveRateCeiling(formData: FormData) {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN") redirect("/workspace");
  const parsed = z.object({ currency: z.enum(["NGN", "USD", "GBP", "EUR"]), level: z.enum(["LEVEL_1", "LEVEL_2", "LEVEL_3", "LEVEL_4"]), amount: z.string() }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return actionError(issueMessage(parsed.error, "Check the rate ceiling."));
  const amount = Number(parsed.data.amount);
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > 2_147_483_647) return actionError("Enter the rate ceiling as a whole number greater than zero.");
  await db.$transaction([
    db.rateCeiling.upsert({ where: { currency_level: { currency: parsed.data.currency, level: parsed.data.level } }, create: { currency: parsed.data.currency, level: parsed.data.level, amount, updatedById: user.id }, update: { amount, updatedById: user.id } }),
    db.auditLog.create({ data: { actorId: user.id, action: "SPECIALIST_RATE_CEILING_UPDATED", entityType: "RateCeiling", entityId: `${parsed.data.currency}_${parsed.data.level}`, metadata: { amount } } }),
  ]);
  revalidatePath("/workspace/operations/settings");
  revalidatePath("/workspace/talent");
}

// Keep the original actions and their redirect/permission semantics for plain forms.
export async function saveCeilingSetting(formData: FormData) {
  try {
    await saveRateCeiling(formData);
    return { success: "Ceiling saved." };
  } catch (error) {
    unstable_rethrow(error);
    return { error: "Couldn’t save this ceiling. Check the value and try again." };
  }
}

export async function saveFeatureSetting(formData: FormData) {
  try {
    await updatePlatformSetting(formData);
    return { success: formData.get("enabled") === "true" ? "Feature enabled." : "Feature paused." };
  } catch (error) {
    unstable_rethrow(error);
    return { error: "Couldn’t update this feature. Try again." };
  }
}

export async function reviewBrief(formData: FormData) {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN" && user.platformRole !== "OPERATIONS") redirect("/workspace");
  const parsed = z.object({ projectId: z.string().min(1), decision: z.enum(["MATCH", "RETURN"]), note: z.string().trim().min(4).max(1000) }).safeParse({ projectId: formData.get("projectId"), decision: formData.get("decision"), note: formData.get("note") });
  if (!parsed.success) return actionError(issueMessage(parsed.error, "Choose a decision and add a review note."));
  const project = await db.project.findUnique({ where: { id: parsed.data.projectId }, select: { id: true, status: true } });
  if (!project || !["SUBMITTED", "IN_REVIEW"].includes(project.status)) return actionError("This brief is not awaiting review.");
  const status = parsed.data.decision === "MATCH" ? "MATCHING" : "DRAFT";
  await db.$transaction([
    db.project.update({ where: { id: project.id }, data: { status } }),
    db.projectReview.create({ data: { projectId: project.id, reviewerId: user.id, decision: parsed.data.decision, note: parsed.data.note } }),
    db.auditLog.create({ data: { actorId: user.id, action: `BRIEF_REVIEW_${parsed.data.decision}`, entityType: "Project", entityId: project.id } }),
  ]);
  revalidatePath("/workspace/operations/briefs");
  revalidatePath(`/workspace/projects/${project.id}`);
  redirect("/workspace/operations/briefs?reviewed=1");
}

/**
 * How milestone payments work (DR-002 / DR-004): Paga wallets, Paystack direct payment, or off.
 * In production this is allowed only with the testers-only production sandbox on, where the
 * setting applies only to payments between named testers (inSandboxPaymentScope). Without it,
 * the setting would apply to every real user, so it is refused here.
 */
export async function setPaymentModel(formData: FormData) {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN") redirect("/workspace");
  const parsed = z.object({ model: z.enum(["WALLET", "PAY_AFTER_APPROVAL", "OFF"]) }).safeParse({ model: formData.get("model") });
  if (!parsed.success) return actionError("Choose a payment method.");
  const { isProductionDeployment, productionSandboxEnabled } = await import("@/server/finance/escrow-provider");
  if (isProductionDeployment() && !productionSandboxEnabled()) return actionError("In production, the payment method can only be changed while the testers-only sandbox is on (KINTOVO_PRODUCTION_SANDBOX=true). Otherwise it would apply to every real user.");
  const before = await db.platformSetting.findUnique({ where: { key: "payment_model" } });
  await db.$transaction(async (tx) => {
    if (parsed.data.model === "OFF") await tx.platformSetting.deleteMany({ where: { key: "payment_model" } });
    else await tx.platformSetting.upsert({ where: { key: "payment_model" }, create: { key: "payment_model", value: { model: parsed.data.model }, updatedById: user.id }, update: { value: { model: parsed.data.model }, updatedById: user.id } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "PAYMENT_MODEL_CHANGED", entityType: "PlatformSetting", entityId: "payment_model", metadata: { from: (before?.value as Record<string, unknown> | null)?.model ?? "OFF", to: parsed.data.model } } });
  });
  revalidatePath("/workspace/operations/settings");
  revalidatePath("/workspace", "layout");
}
