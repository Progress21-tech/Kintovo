import { db } from "@/server/db";
import { canManageProjects } from "@/server/permissions";
import { suggestProjectPlan } from "@/server/project-plan-ai";
import { projectPlanSchema, scopeAnswersSchema, type PlanSection, type ProjectPlan, type ScopeAnswers } from "@/server/project-plan-schema";
import { seedProjectPlan } from "@/server/seed-project-plan";

const defaults = ["What would make the first delivery useful to your business?", "What inputs or constraints should the team confirm first?"];
const changed = { error: "This plan changed while you were working. Reload to see the latest version." };
type Actor = { id: string; email: string };
type PlanningChange =
  | { kind: "clarify"; answers: string[]; note: string }
  | { kind: "edit"; plan: ProjectPlan }
  | { kind: "generate"; section?: PlanSection; consent: boolean }
  | { kind: "approve" };

export async function loadPlanningState(projectId: string, actorId: string) {
  const project = await db.project.findUnique({
    where: { id: projectId },
    include: {
      brief: true,
      workstreams: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      scopingSession: { include: { versions: { orderBy: { number: "desc" }, take: 1 } } },
      organisation: { select: { memberships: { where: { userId: actorId }, select: { role: true } } } },
    },
  });
  if (!project?.brief || !project.organisation.memberships[0]) return null;
  const current = project.scopingSession?.versions[0];
  const questions = [...new Set(project.brief.scopeQuestions.filter(question => question.trim().length >= 2 && question.length <= 240))];
  const saved = scopeAnswersSchema.safeParse(project.brief.scopeAnswers);
  const answers: ScopeAnswers = (questions.length ? questions : defaults).slice(0, 12).map(question => ({
    question, answer: saved.data?.find(item => item.question === question)?.answer ?? "",
  }));
  return {
    project,
    brief: project.brief,
    current,
    plan: current ? projectPlanSchema.parse(current.plan) : seedProjectPlan(project.brief.objective, project.workstreams),
    answers,
    note: project.scopingSession?.note ?? "",
    summary: project.scopingSession?.summary ?? "",
    revision: project.updatedAt.toISOString(),
    editable: project.status === "DRAFT" && current?.source !== "APPROVED" && canManageProjects(project.organisation.memberships[0].role),
  };
}

export async function changeProjectPlan(projectId: string, actor: Actor, expected: string, change: PlanningChange) {
  const state = await loadPlanningState(projectId, actor.id);
  if (!state?.editable) return { error: "Only a project manager can change an open draft plan." };
  if (state.revision !== expected) return changed;
  if (change.kind === "approve" && !state.current) return { error: "Save a version before approving the plan." };
  if (change.kind === "clarify" && change.answers.length !== state.answers.length) return changed;

  let plan = state.plan;
  if (change.kind === "edit") plan = projectPlanSchema.parse(change.plan);
  if (change.kind === "generate") {
    const result = await suggestProjectPlan({
      userId: actor.id, email: actor.email, organisationId: state.project.organisationId, consent: change.consent,
    }, state.brief, state, change.section);
    if ("error" in result) {
      if (result.error === "daily_limit" || result.error === "rate_limited") return { error: "AI is busy right now. You can keep editing your saved plan." };
      if (result.error === "access_denied" || result.error === "not_configured") return { error: "Gemini suggestions require an eligible account, configuration and consent." };
      return { error: "Gemini could not provide a valid suggestion. You can keep editing the current plan." };
    }
    plan = result.result;
  }

  const saved = await db.$transaction(async tx => {
    const membership = await tx.organisationMembership.findUnique({
      where: { organisationId_userId: { organisationId: state.project.organisationId, userId: actor.id } },
    });
    if (!membership || !canManageProjects(membership.role)) return false;
    // Claim the project revision before writing. Submission and the legacy editor update the same row.
    const claimed = await tx.project.updateMany({
      where: { id: projectId, status: "DRAFT", updatedAt: state.project.updatedAt },
      data: { updatedAt: new Date(Math.max(Date.now(), state.project.updatedAt.getTime() + 1)) },
    });
    if (!claimed.count) return false;
    if (change.kind === "clarify") {
      const answers = state.answers.map((item, index) => ({ question: item.question, answer: change.answers[index] }));
      const highlights = answers.filter(item => item.answer).map(item => `${item.question} ${item.answer.replace(/\s+/g, " ").slice(0, 180)}`);
      const summary = [...highlights, change.note].filter(Boolean).join("\n").slice(0, 2600);
      const notes = { note: change.note, summary };
      await tx.projectBrief.update({ where: { projectId }, data: { scopeAnswers: answers } });
      await tx.scopingSession.upsert({ where: { projectId }, create: { projectId, ...notes }, update: notes });
      if (state.current) return true;
    } else if (!state.project.scopingSession) {
      await tx.scopingSession.create({ data: { projectId } });
    }
    const source = change.kind === "approve" ? "APPROVED" : change.kind === "edit" ? "EDITED" : change.kind === "generate" ? "AI_DRAFT" : "RULES";
    const version = await tx.planVersion.create({ data: {
      projectId, number: (state.current?.number ?? 0) + 1, createdById: actor.id,
      source, section: change.kind === "generate" ? change.section : undefined, plan,
    } });
    if (change.kind !== "approve") return true;

    const roles = new Map(plan.roles.map(item => [item.id, item.title]));
    const streams = new Map(plan.workstreams.map(item => [item.id, item.title]));
    const deliverables = new Map(plan.deliverables.map(item => [item.id, item]));
    const dependencies = (ids: string[]) => ids.map(id => streams.get(id)!);
    await tx.workstream.deleteMany({ where: { projectId } });
    await tx.workstream.createMany({ data: plan.workstreams.map(stream => {
      const scoped = plan.deliverables.filter(item => item.workstreamId === stream.id);
      return {
        projectId, name: stream.title, description: stream.description, capabilities: stream.capabilities, source: "APPROVED_PLAN",
        recommendedRoles: [...new Set(scoped.map(item => roles.get(item.roleId)!))],
        deliverables: scoped.map(item => item.title), dependencies: dependencies(stream.dependsOn),
      };
    }) });
    await tx.milestone.createMany({ data: plan.milestones.map((item, index) => {
      const scheduled = item.deliverableIds.map(id => deliverables.get(id)!);
      return {
        projectId, plannedVersionId: version.id, planPosition: index + 1, title: item.title, description: item.description,
        currency: state.brief.currency, dueAt: item.dueDate ? new Date(`${item.dueDate}T12:00:00.000Z`) : null,
        deliverables: scheduled.map(item => item.title),
        acceptanceCriteria: scheduled.flatMap(item => item.acceptanceCriteria.map(criterion => `${item.title}: ${criterion}`)),
      };
    }) });
    await tx.auditLog.create({ data: { actorId: actor.id, action: "PROJECT_PLANNING_APPROVED", entityType: "Project", entityId: projectId, metadata: { version: version.number } } });
    return true;
  });
  return saved ? { success: true } : changed;
}
