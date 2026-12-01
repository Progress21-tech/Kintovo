"use server";

import { revalidatePath } from "next/cache";
import { actionError } from "@/server/action-feedback";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";

export async function expressInterestInProject(formData: FormData) {
  const user = await requireUser();
  const projectId = String(formData.get("projectId") ?? "").trim();
  if (!projectId) return actionError("This project could not be found. Refresh the page and try again.");
  const profile = await db.professionalProfile.findFirst({ where: { userId: user.id, isPublished: true, trustReviews: { some: { dimension: "PORTFOLIO_SKILLS", status: "APPROVED" } } }, select: { id: true } });
  if (!profile) return actionError("Your professional profile must be published and its portfolio review approved before you can express interest.");
  const project = await db.project.findUnique({ where: { id: projectId }, select: { id: true, title: true, status: true, createdById: true, organisationId: true } });
  if (!project || project.status !== "MATCHING") return actionError("This project is no longer accepting interest.");
  const [membership, existing] = await Promise.all([
    db.organisationMembership.findUnique({ where: { organisationId_userId: { organisationId: project.organisationId, userId: user.id } }, select: { id: true } }),
    db.engagement.findUnique({ where: { projectId_professionalProfileId: { projectId: project.id, professionalProfileId: profile.id } }, select: { id: true } }),
  ]);
  if (membership || existing) return actionError("You have already expressed interest in this project, or it belongs to your own organisation.");
  await db.$transaction(async (tx) => {
    const created = await tx.engagement.create({ data: { projectId: project.id, professionalProfileId: profile.id, createdById: user.id, status: "PROPOSED", message: "Specialist expressed interest through approved project discovery." } });
    await tx.notification.create({ data: { category: "PROPOSAL", userId: project.createdById, title: "Specialist expressed interest", body: `A reviewed Specialist is interested in “${project.title}”. Open the project workspace to review their profile and proposal.` } });
    await tx.auditLog.create({ data: { actorId: user.id, action: "SPECIALIST_INTERESTED_IN_PROJECT", entityType: "Engagement", entityId: created.id, metadata: { projectId: project.id } } });
  });
  revalidatePath("/workspace/opportunities");
  revalidatePath(`/workspace/projects/${project.id}`);
}
