import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";
import { buildScopePlan, type ScopePlan } from "@/server/scoping";
import { generateScopePlan, SCOPE_PROMPT_VERSION, type ScopeAiAccess, type ScopeChatMessage, type ScopeInput } from "@/server/scope-service";

type BriefInput = Omit<Prisma.ProjectBriefCreateWithoutProjectInput, "scopeQuestions" | "scopeAssumptions" | "scopeGeneratedBy" | "scopePromptVersion">;
type DraftInput = Pick<Prisma.ProjectUncheckedCreateInput, "title" | "path" | "organisationId" | "createdById"> & { brief: BriefInput };

/** The brief and its local plan are durable before any external request is made. */
export async function saveProjectDraft(input: DraftInput, scopeInput: ScopeInput, access: ScopeAiAccess, conversation?: ScopeChatMessage[], currentPlan?: ScopePlan) {
  const { brief, ...projectData } = input;
  const rules = buildScopePlan(scopeInput);
  const project = await db.$transaction(async (tx) => {
    const created = await tx.project.create({
      data: {
        ...projectData,
        brief: { create: { ...brief, scopeQuestions: rules.questions, scopeAssumptions: rules.assumptions, scopeGeneratedBy: "RULES_V1", scopePromptVersion: SCOPE_PROMPT_VERSION } },
        workstreams: { create: rules.workstreams.map(stream => ({ ...stream, source: "RULES_V1" })) },
      },
      select: { id: true, updatedAt: true },
    });
    await tx.auditLog.create({ data: { actorId: input.createdById, action: "PROJECT_BRIEF_DRAFT_CREATED", entityType: "Project", entityId: created.id } });
    return created;
  });

  if (!access.consent) return { id: project.id };
  try {
    const result = await generateScopePlan(access, scopeInput, conversation, currentPlan);
    if ("error" in result) return { id: project.id, fallback: result.error === "daily_limit" || result.error === "rate_limited" ? "busy" : "rules" };
    const { plan } = result;
    await db.$transaction(async (tx) => {
      // The plan editor also advances updatedAt. Do not overwrite an edited or submitted brief.
      const unchanged = await tx.project.updateMany({
        where: { id: project.id, status: "DRAFT", updatedAt: project.updatedAt },
        data: { updatedAt: new Date(Math.max(Date.now(), project.updatedAt.getTime() + 1)) },
      });
      if (!unchanged.count) return;
      await tx.projectBrief.update({ where: { projectId: project.id }, data: {
        scopeQuestions: plan.questions, scopeAssumptions: plan.assumptions,
        scopeGeneratedBy: "AI_COMPATIBLE", scopePromptVersion: SCOPE_PROMPT_VERSION,
      } });
      await tx.workstream.deleteMany({ where: { projectId: project.id } });
      await tx.workstream.createMany({ data: plan.workstreams.map(stream => ({ ...stream, source: "AI_COMPATIBLE", projectId: project.id })) });
    }, { maxWait: 2000, timeout: 5000 });
  } catch {
    console.warn("[Kintovo AI] Kept the already-saved rules-based plan.");
    return { id: project.id, fallback: "rules" };
  }
  return { id: project.id };
}
