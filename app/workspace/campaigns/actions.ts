"use server";

import { revalidatePath } from "next/cache";
import { actionError, issueMessage } from "@/server/action-feedback";
import { redirect } from "next/navigation";
import { z } from "zod";
import { optionalHttpUrl, httpUrl } from "@/server/validation";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { canManageProjects } from "@/server/permissions";
import { calculateCreatorBonus, validManualAttributionEventId } from "@/server/campaigns";
import { platformFlag } from "@/server/settings";
import { compensationModels, refundTreatments, validateCompensation } from "@/server/attribution";

const campaignDetails = z.object({
  objective: z.string().trim().min(10).max(1000),
  targetAudience: z.string().trim().max(1000).optional(),
  targetGeography: z.string().trim().max(300).optional(),
  postingSchedule: z.string().trim().max(1000).optional(),
  approvalRequirements: z.string().trim().max(1000).optional(),
  reportingRequirements: z.string().trim().max(1000).optional(),
  budget: z.string().optional(),
  compensationModel: z.enum(compensationModels),
  conversionRule: z.string().trim().max(1000).optional(),
  attributionWindowDays: z.coerce.number().int().min(1).max(90),
  attributionExclusions: z.string().trim().max(1000).optional(),
  refundTreatment: z.enum(refundTreatments),
});
import { processCompensationNow, queueCompensation } from "@/server/outbox-handlers";
import { emitAutomationEvent } from "@/server/automation";

const currencies = ["NGN", "USD", "GBP", "EUR"] as const;
function integer(value: FormDataEntryValue | null, fallback = 0) { const raw = String(value ?? "").trim(); if (!raw) return fallback; const result = Number(raw); return Number.isSafeInteger(result) && result >= 0 && result <= 2_147_483_647 ? result : NaN; }
function lines(value: string) { return [...new Set(value.split("\n").map((item) => item.trim()).filter(Boolean))].slice(0, 15); }
async function campaignManager(campaignId: string, userId: string) {
  const campaign = await db.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return null;
  if (campaign.organisationId) {
    const membership = await db.organisationMembership.findUnique({ where: { organisationId_userId: { organisationId: campaign.organisationId, userId } } });
    return membership && canManageProjects(membership.role) ? campaign : null;
  }
  return campaign.createdById === userId ? campaign : null;
}

export async function createCampaign(formData: FormData) {
  const user = await requireUser();
  if (!await platformFlag("CAMPAIGNS_ENABLED")) return actionError("Creator campaigns are currently turned off.");
  const input = z.object({ title: z.string().trim().min(4).max(140), brief: z.string().trim().min(30).max(4000), organisationId: z.string().min(1), platforms: z.string().max(500), contentTypes: z.string().max(500), usageRights: z.string().trim().max(2000).optional(), landingUrl: optionalHttpUrl().optional(), startsAt: z.string().optional(), endsAt: z.string().optional(), currency: z.enum(currencies), fixedFee: z.string(), bonusRate: z.string(), bonusCap: z.string().optional(), bonusTerms: z.string().trim().max(1000).optional() }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Check the campaign details."));
  const details = campaignDetails.safeParse(Object.fromEntries(formData.entries()));
  if (!details.success) return actionError(issueMessage(details.error, "Check the campaign details."));
  const budget = details.data.budget?.trim() ? integer(details.data.budget) : null;
  if (budget !== null && !Number.isSafeInteger(budget)) return actionError("Enter the budget as a whole number.");
  const startsAt = input.data.startsAt ? new Date(`${input.data.startsAt}T12:00:00.000Z`) : null;
  const endsAt = input.data.endsAt ? new Date(`${input.data.endsAt}T12:00:00.000Z`) : null;
  if ((startsAt && Number.isNaN(startsAt.getTime())) || (endsAt && Number.isNaN(endsAt.getTime())) || (startsAt && endsAt && endsAt < startsAt)) return actionError("Check the campaign dates. The end date cannot be before the start date.");
  const fixedFee = integer(formData.get("fixedFee")); const bonusRate = integer(formData.get("bonusRate")); const bonusCap = input.data.bonusCap?.trim() ? integer(input.data.bonusCap) : null;
  if (!Number.isSafeInteger(fixedFee) || !Number.isSafeInteger(bonusRate) || bonusRate > 10000 || (bonusCap !== null && !Number.isSafeInteger(bonusCap))) return actionError("Enter the fixed fee, bonus rate and bonus cap as whole numbers. The bonus rate cannot exceed 10,000 basis points.");
  const compensationError = validateCompensation(details.data.compensationModel, fixedFee, bonusRate);
  if (compensationError) return actionError(compensationError);
  const membership = await db.organisationMembership.findUnique({ where: { organisationId_userId: { organisationId: input.data.organisationId, userId: user.id } } });
  if (!membership || !canManageProjects(membership.role)) return actionError("Your organisation role cannot create campaigns.");
  const organisationId = membership.organisationId;
  const creatorIds = [...new Set(formData.getAll("creatorProfileIds").map(String))].slice(0, 50);
  const eligible = creatorIds.length ? await db.creatorProfile.findMany({ where: { id: { in: creatorIds }, isPublished: true, trustReviews: { some: { dimension: "PORTFOLIO_SKILLS", status: "APPROVED" } } }, select: { id: true, userId: true } }) : [];
  if (eligible.length !== creatorIds.length) return actionError("One or more selected creators are no longer available. Refresh the page and choose again.");
  const campaign = await db.$transaction(async (tx) => {
    const created = await tx.campaign.create({ data: { title: input.data.title, brief: input.data.brief, createdById: user.id, organisationId, platforms: lines(input.data.platforms), contentTypes: lines(input.data.contentTypes), usageRights: input.data.usageRights || null, landingUrl: input.data.landingUrl || null, startsAt, endsAt, currency: input.data.currency, status: creatorIds.length ? "INVITING" : "DRAFT",
      objective: details.data.objective, targetAudience: details.data.targetAudience || null, targetGeography: details.data.targetGeography || null,
      postingSchedule: details.data.postingSchedule || null, approvalRequirements: details.data.approvalRequirements || null, reportingRequirements: details.data.reportingRequirements || null,
      budget, compensationModel: details.data.compensationModel, conversionRule: details.data.conversionRule || null, attributionWindowDays: details.data.attributionWindowDays,
      attributionExclusions: details.data.attributionExclusions || null, refundTreatment: details.data.refundTreatment } });
    for (const creator of eligible) {
      await tx.campaignCreator.create({ data: { campaignId: created.id, creatorId: creator.id, fixedFee, bonusRate, bonusCap, bonusTerms: input.data.bonusTerms || null, contractTerms: `Campaign: ${created.title}\nArrangement: ${details.data.compensationModel.replace("_", " ").toLowerCase()}\nAttribution: last tracked click within ${details.data.attributionWindowDays} days; clicks alone are never conversions\nRefunded or cancelled orders: ${details.data.refundTreatment === "INCLUDE_REFUNDED" ? "still count" : "do not count"}${details.data.conversionRule ? `\nEligible conversion: ${details.data.conversionRule}` : ""}${details.data.attributionExclusions ? `\nExclusions: ${details.data.attributionExclusions}` : ""}\nUsage rights: ${input.data.usageRights || "As agreed in this campaign brief"}\nFixed compensation: ${input.data.currency} ${fixedFee}\nPerformance bonus: ${bonusRate} basis points${bonusCap === null ? " (no stated cap)" : `, capped at ${input.data.currency} ${bonusCap}`}\n${input.data.bonusTerms || ""}` } });
      await tx.notification.create({ data: { category: "CAMPAIGN", userId: creator.userId, title: "Creator campaign invitation", body: `You have been invited to review “${created.title}”. Review its terms before accepting.` } });
    }
    await tx.auditLog.create({ data: { actorId: user.id, action: "CAMPAIGN_CREATED", entityType: "Campaign", entityId: created.id, metadata: { invitedCreators: eligible.length } } });
    return created;
  });
  revalidatePath("/workspace/campaigns");
  revalidatePath("/workspace/operations");
  redirect(`/workspace/campaigns?created=${campaign.id}`);
}

export async function inviteCampaignCreators(formData: FormData) {
  const user = await requireUser();
  if (!await platformFlag("CAMPAIGNS_ENABLED")) return actionError("Creator campaigns are currently turned off.");
  const input = z.object({ campaignId: z.string().min(1), fixedFee: z.string(), bonusRate: z.string(), bonusCap: z.string().optional(), bonusTerms: z.string().trim().max(1000).optional() }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Check the invitation terms."));
  const campaign = await campaignManager(input.data.campaignId, user.id);
  if (!campaign || !["DRAFT", "INVITING", "ACTIVE"].includes(campaign.status)) return actionError("This campaign cannot invite creators in its current state, or you cannot manage it.");
  const fixedFee = integer(formData.get("fixedFee")); const bonusRate = integer(formData.get("bonusRate")); const bonusCap = input.data.bonusCap?.trim() ? integer(input.data.bonusCap) : null;
  if (!Number.isSafeInteger(fixedFee) || !Number.isSafeInteger(bonusRate) || bonusRate > 10000 || (bonusCap !== null && !Number.isSafeInteger(bonusCap))) return actionError("Enter the fixed fee, bonus rate and bonus cap as whole numbers. The bonus rate cannot exceed 10,000 basis points.");
  const creatorIds = [...new Set(formData.getAll("creatorProfileIds").map(String))].slice(0, 50);
  if (!creatorIds.length) return actionError("Select at least one creator to invite.");
  const existing = await db.campaignCreator.findMany({ where: { campaignId: campaign.id }, select: { creatorId: true } });
  const eligible = await db.creatorProfile.findMany({ where: { id: { in: creatorIds.filter((id) => !existing.some((item) => item.creatorId === id)) }, isPublished: true, trustReviews: { some: { dimension: "PORTFOLIO_SKILLS", status: "APPROVED" } } }, select: { id: true, userId: true } });
  if (!eligible.length || eligible.length !== creatorIds.filter((id) => !existing.some((item) => item.creatorId === id)).length) return actionError("Select creators who have not already been invited and are still available.");
  await db.$transaction(async (tx) => {
    for (const creator of eligible) {
      await tx.campaignCreator.create({ data: { campaignId: campaign.id, creatorId: creator.id, fixedFee, bonusRate, bonusCap, bonusTerms: input.data.bonusTerms || null, contractTerms: `Campaign: ${campaign.title}\nArrangement: ${campaign.compensationModel.replace("_", " ").toLowerCase()}\nAttribution: last tracked click within ${campaign.attributionWindowDays} days; clicks alone are never conversions\nRefunded or cancelled orders: ${campaign.refundTreatment === "INCLUDE_REFUNDED" ? "still count" : "do not count"}\nUsage rights: ${campaign.usageRights || "As agreed in this campaign brief"}\nFixed compensation: ${campaign.currency} ${fixedFee}\nPerformance bonus: ${bonusRate} basis points${bonusCap === null ? " (no stated cap)" : `, capped at ${campaign.currency} ${bonusCap}`}\n${input.data.bonusTerms || ""}` } });
      await tx.notification.create({ data: { category: "CAMPAIGN", userId: creator.userId, title: "Creator campaign invitation", body: `You have been invited to review “${campaign.title}”. Review its terms before accepting.` } });
    }
    await tx.campaign.update({ where: { id: campaign.id }, data: { status: campaign.status === "DRAFT" ? "INVITING" : campaign.status } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "CAMPAIGN_CREATORS_INVITED", entityType: "Campaign", entityId: campaign.id, metadata: { count: eligible.length } } });
  });
  revalidatePath("/workspace/campaigns");
}

export async function respondCampaignInvitation(formData: FormData) {
  const user = await requireUser();
  const parsed = z.object({ campaignCreatorId: z.string().min(1), decision: z.enum(["ACCEPTED", "DECLINED"]) }).safeParse({ campaignCreatorId: formData.get("campaignCreatorId"), decision: formData.get("decision") });
  if (!parsed.success) return actionError(issueMessage(parsed.error, "Choose whether to accept or decline the invitation."));
  const invitation = await db.campaignCreator.findUnique({ where: { id: parsed.data.campaignCreatorId }, include: { creator: { select: { userId: true } }, campaign: { select: { id: true, title: true, status: true } } } });
  if (!invitation || invitation.creator.userId !== user.id || invitation.status !== "INVITED" || !["INVITING", "ACTIVE"].includes(invitation.campaign.status)) return actionError("This invitation is no longer open.");
  await db.$transaction(async (tx) => {
    await tx.campaignCreator.update({ where: { id: invitation.id }, data: { status: parsed.data.decision, ...(parsed.data.decision === "ACCEPTED" ? { acceptedAt: new Date(), contractAcceptedAt: new Date() } : {}) } });
    await tx.auditLog.create({ data: { actorId: user.id, action: `CAMPAIGN_INVITATION_${parsed.data.decision}`, entityType: "CampaignCreator", entityId: invitation.id } });
    if (parsed.data.decision === "ACCEPTED") await tx.campaign.update({ where: { id: invitation.campaign.id }, data: { status: "ACTIVE" } });
  });
  revalidatePath("/workspace/campaigns");
}

export async function updateCampaignStatus(formData: FormData) {
  const user = await requireUser();
  const input = z.object({ campaignId: z.string().min(1), status: z.enum(["ACTIVE", "PAUSED", "COMPLETED", "CANCELLED"]) }).safeParse({ campaignId: formData.get("campaignId"), status: formData.get("status") });
  if (!input.success) return actionError(issueMessage(input.error, "Choose a valid campaign status."));
  const campaign = await campaignManager(input.data.campaignId, user.id);
  if (!campaign) return actionError("You cannot manage this campaign.");
  const allowed: Record<string, string[]> = { DRAFT: ["CANCELLED"], INVITING: ["ACTIVE", "PAUSED", "CANCELLED"], ACTIVE: ["PAUSED", "COMPLETED", "CANCELLED"], PAUSED: ["ACTIVE", "CANCELLED"] };
  if (!allowed[campaign.status]?.includes(input.data.status)) return actionError("The campaign cannot move to that status from its current state.");
  if (input.data.status === "COMPLETED") {
    const pendingContent = await db.campaignContent.count({ where: { campaignCreator: { campaignId: campaign.id }, status: { in: ["SUBMITTED", "REVISION_REQUESTED"] } } });
    const pendingAttributions = await db.campaignAttribution.count({ where: { campaignCreator: { campaignId: campaign.id }, status: "PENDING" } });
    if (pendingContent || pendingAttributions) return actionError("Review all submitted content and pending sales events before completing the campaign.");
  }
  await db.$transaction(async (tx) => {
    await tx.campaign.update({ where: { id: campaign.id }, data: { status: input.data.status } });
    if (input.data.status === "COMPLETED") await tx.campaignCreator.updateMany({ where: { campaignId: campaign.id, status: { in: ["ACTIVE", "ACCEPTED"] } }, data: { status: "COMPLETED", completedAt: new Date() } });
    if (input.data.status === "CANCELLED") await tx.campaignCreator.updateMany({ where: { campaignId: campaign.id, status: { in: ["INVITED", "ACCEPTED", "ACTIVE"] } }, data: { status: "CANCELLED" } });
    await tx.auditLog.create({ data: { actorId: user.id, action: `CAMPAIGN_${input.data.status}`, entityType: "Campaign", entityId: campaign.id } });
  });
  revalidatePath("/workspace/campaigns");
  revalidatePath("/workspace/reports");
}

export async function submitCampaignContent(formData: FormData) {
  const user = await requireUser();
  const input = z.object({ campaignCreatorId: z.string().min(1), title: z.string().trim().min(3).max(140), submissionUrl: optionalHttpUrl().optional(), note: z.string().trim().min(10).max(2500) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Check the content submission."));
  const invitation = await db.campaignCreator.findUnique({ where: { id: input.data.campaignCreatorId }, include: { creator: { select: { userId: true } }, campaign: { select: { id: true, createdById: true, status: true } } } });
  if (!invitation || invitation.creator.userId !== user.id || !["ACCEPTED", "ACTIVE"].includes(invitation.status) || invitation.campaign.status !== "ACTIVE") return actionError("Content can only be submitted to an active campaign you have accepted.");
  const content = await db.campaignContent.create({ data: { campaignCreatorId: invitation.id, title: input.data.title, submissionUrl: input.data.submissionUrl || null, note: input.data.note } });
  await db.$transaction([
    db.notification.create({ data: { category: "CAMPAIGN", userId: invitation.campaign.createdById, title: "Campaign content submitted", body: `A creator submitted “${content.title}” for review.` } }),
    db.auditLog.create({ data: { actorId: user.id, action: "CAMPAIGN_CONTENT_SUBMITTED", entityType: "CampaignContent", entityId: content.id } }),
  ]);
  revalidatePath("/workspace/campaigns");
}

export async function reviewCampaignContent(formData: FormData) {
  const user = await requireUser();
  const input = z.object({ contentId: z.string().min(1), decision: z.enum(["APPROVED", "REVISION_REQUESTED", "REJECTED"]), reviewerNote: z.string().trim().min(4).max(1500) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Choose a decision and add a review note."));
  const content = await db.campaignContent.findUnique({ where: { id: input.data.contentId }, include: { campaignCreator: { include: { campaign: true, creator: { select: { userId: true } } } } } });
  if (!content || !(await campaignManager(content.campaignCreator.campaignId, user.id)) || !["SUBMITTED", "REVISION_REQUESTED"].includes(content.status)) return actionError("This content is no longer awaiting review, or you cannot review it.");
  await db.$transaction(async (tx) => {
    await tx.campaignContent.update({ where: { id: content.id }, data: { status: input.data.decision, reviewerId: user.id, reviewerNote: input.data.reviewerNote, reviewedAt: new Date() } });
    await tx.notification.create({ data: { category: "CAMPAIGN", userId: content.campaignCreator.creator.userId, title: `Campaign content ${input.data.decision.toLowerCase().replaceAll("_", " ")}`, body: input.data.reviewerNote } });
    await tx.auditLog.create({ data: { actorId: user.id, action: `CAMPAIGN_CONTENT_${input.data.decision}`, entityType: "CampaignContent", entityId: content.id } });
  });
  revalidatePath("/workspace/campaigns");
}

export async function recordPublishedContent(formData: FormData) {
  const user = await requireUser();
  const input = z.object({ contentId: z.string().min(1), publishedUrl: httpUrl() }).safeParse({ contentId: formData.get("contentId"), publishedUrl: formData.get("publishedUrl") });
  if (!input.success) return actionError(issueMessage(input.error, "Enter the published content link."));
  const content = await db.campaignContent.findUnique({ where: { id: input.data.contentId }, include: { campaignCreator: { include: { creator: { select: { userId: true } }, campaign: true } } } });
  if (!content || content.campaignCreator.creator.userId !== user.id || content.status !== "APPROVED") return actionError("Only approved content you submitted can be marked as published.");
  let pagaObligationId: string | null = null;
  await db.$transaction(async (tx) => {
    await tx.campaignContent.update({ where: { id: content.id }, data: { status: "PUBLISHED", publishedUrl: input.data.publishedUrl, publishedAt: new Date() } });
    if (content.campaignCreator.fixedFee > 0) {
      const existing = await tx.compensationObligation.findUnique({ where: { campaignCreatorId: content.campaignCreatorId }, select: { id: true } });
      if (!existing) {
        const obligation = await tx.compensationObligation.create({ data: { reference: `CAMPAIGN-${content.campaignCreatorId}`, campaignCreatorId: content.campaignCreatorId, recipientId: content.campaignCreator.creator.userId, createdById: content.campaignCreator.campaign.createdById, amount: content.campaignCreator.fixedFee, currency: content.campaignCreator.campaign.currency, provider: "PAGA", simulated: false } });
        pagaObligationId = obligation.id;
        await queueCompensation(tx, obligation.id);
      }
    }
    await tx.auditLog.create({ data: { actorId: user.id, action: "CAMPAIGN_CONTENT_PUBLISHED", entityType: "CampaignContent", entityId: content.id } });
    await emitAutomationEvent(tx, { type: "campaign.content.published", aggregateId: content.id, data: { campaignId: content.campaignCreator.campaign.id, contentId: content.id } });
  });
  if (pagaObligationId) await processCompensationNow(pagaObligationId);
  revalidatePath("/workspace/earnings");
  revalidatePath("/workspace/operations/finance");
  revalidatePath("/workspace/campaigns");
}

export async function submitManualAttribution(formData: FormData) {
  const user = await requireUser();
  if (!await platformFlag("MANUAL_ATTRIBUTION_ENABLED")) return actionError("Manual test sales events are currently turned off.");
  const input = z.object({ campaignCreatorId: z.string().min(1), eventId: z.string().trim().min(3).max(100), orderReference: z.string().trim().max(120).optional(), amount: z.string(), currency: z.enum(currencies) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Check the test event details."));
  if (!validManualAttributionEventId(input.data.eventId)) return actionError("The event ID must be 3–100 letters, numbers, dots, colons, dashes or underscores.");
  const amount = integer(input.data.amount);
  if (!Number.isSafeInteger(amount)) return actionError("Enter the order amount as a whole number.");
  const participation = await db.campaignCreator.findUnique({ where: { id: input.data.campaignCreatorId }, include: { creator: { select: { userId: true } }, campaign: { select: { id: true, currency: true } } } });
  if (!participation || participation.creator.userId !== user.id || !["ACCEPTED", "ACTIVE", "COMPLETED"].includes(participation.status) || input.data.currency !== participation.campaign.currency) return actionError("You cannot record sales for this campaign, or the currency does not match the campaign currency.");
  try {
    const attribution = await db.campaignAttribution.create({ data: { campaignCreatorId: participation.id, sourceEventId: input.data.eventId, orderReference: input.data.orderReference || null, amount, currency: input.data.currency } });
    await db.auditLog.create({ data: { actorId: user.id, action: "CAMPAIGN_TEST_ATTRIBUTION_SUBMITTED", entityType: "CampaignAttribution", entityId: attribution.id } });
  } catch { return actionError("This event could not be recorded. Its event ID may already have been used."); }
  revalidatePath("/workspace/campaigns");
}

export async function reviewManualAttribution(formData: FormData) {
  const user = await requireUser();
  const input = z.object({ attributionId: z.string().min(1), decision: z.enum(["APPROVED", "REJECTED"]), reviewerNote: z.string().trim().min(4).max(1000) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return actionError(issueMessage(input.error, "Choose a decision and add a review note."));
  if (!["ADMIN", "OPERATIONS", "FINANCE"].includes(user.platformRole)) return actionError("Only operations or finance staff can review sales events.");
  const attribution = await db.campaignAttribution.findUnique({ where: { id: input.data.attributionId }, include: { campaignCreator: { include: { campaign: true, creator: { select: { userId: true } } } } } });
  if (!attribution || attribution.status !== "PENDING") return actionError("This sales event has already been reviewed.");
  const reviewedAt = new Date();
  let pagaObligationId: string | null = null;
  await db.$transaction(async (tx) => {
    let bonusAmount = 0;
    if (input.data.decision === "APPROVED") {
      const previous = await tx.campaignAttribution.aggregate({ where: { campaignCreatorId: attribution.campaignCreatorId, status: "APPROVED" }, _sum: { bonusAmount: true } });
      bonusAmount = calculateCreatorBonus(attribution.amount, attribution.campaignCreator.bonusRate, attribution.campaignCreator.bonusCap, previous._sum.bonusAmount ?? 0);
    }
    await tx.campaignAttribution.update({ where: { id: attribution.id }, data: { status: input.data.decision, reviewedAt, reviewerId: user.id, reviewerNote: input.data.reviewerNote, bonusAmount } });
    if (bonusAmount > 0 && input.data.decision === "APPROVED") {
      const obligation = await tx.compensationObligation.create({ data: { reference: `BONUS-${attribution.id}`, attributionId: attribution.id, recipientId: attribution.campaignCreator.creator.userId, createdById: attribution.campaignCreator.campaign.createdById, amount: bonusAmount, currency: attribution.currency, provider: "PAGA", simulated: false } });
      pagaObligationId = obligation.id;
      await queueCompensation(tx, obligation.id);
    }
    await tx.auditLog.create({ data: { actorId: user.id, action: `CAMPAIGN_ATTRIBUTION_${input.data.decision}`, entityType: "CampaignAttribution", entityId: attribution.id, metadata: { bonusAmount } } });
  });
  if (pagaObligationId) await processCompensationNow(pagaObligationId);
  revalidatePath("/workspace/earnings");
  revalidatePath("/workspace/operations/finance");
  revalidatePath("/workspace/campaigns");
  revalidatePath("/workspace/operations/campaigns");
}

export async function submitCampaignRating(_state: { error?: string; success?: string }, formData: FormData): Promise<{ error?: string; success?: string }> {
  const user = await requireUser();
  const input = z.object({ campaignCreatorId: z.string().min(1), rating: z.string(), comment: z.string().trim().max(1000) }).safeParse(Object.fromEntries(formData.entries()));
  if (!input.success) return { error: issueMessage(input.error, "Select a rating from one to five.") };
  const rating = Number(input.data.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: "Select a rating from one to five." };
  const participation = await db.campaignCreator.findUnique({ where: { id: input.data.campaignCreatorId }, include: { campaign: { select: { id: true, title: true, status: true, createdById: true } }, creator: { select: { userId: true } } } });
  if (!participation || participation.status !== "COMPLETED" || participation.campaign.status !== "COMPLETED") return { error: "Campaign ratings are available after the campaign is complete." };
  const isCreator = participation.creator.userId === user.id;
  const isManager = !isCreator && Boolean(await campaignManager(participation.campaignId, user.id));
  if (!isCreator && !isManager) return { error: "Only a campaign participant can submit this rating." };
  const revieweeId = isCreator ? participation.campaign.createdById : participation.creator.userId;
  if (revieweeId === user.id) return { error: "You cannot rate your own account." };
  try {
    const created = await db.campaignRating.create({ data: { campaignCreatorId: participation.id, reviewerId: user.id, revieweeId, rating, comment: input.data.comment || null } });
    await db.auditLog.create({ data: { actorId: user.id, action: "CAMPAIGN_RATING_SUBMITTED", entityType: "CampaignRating", entityId: created.id, metadata: { rating, campaignId: participation.campaign.id } } });
  } catch (error) {
    if (error instanceof Error && error.message.includes("Unique constraint")) return { error: "You have already rated this completed campaign." };
    throw error;
  }
  revalidatePath("/workspace/campaigns");
  revalidatePath("/workspace/admin");
  revalidatePath("/workspace/admin/users");
  return { success: "Your campaign rating has been recorded." };
}
