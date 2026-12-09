import { z } from "zod";

const text = (max: number) => z.string().trim().min(2).max(max);
const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,49}$/)
  .refine(value => !/\d(?:-?\d){6}/.test(value), { message: "Use a short ID without a long numeric sequence." });
export const planningLimits = { workstreams: 12, roles: 16, deliverables: 24, milestones: 12, risks: 10 } as const;

const sections = {
  overview: text(1800),
  workstreams: z.array(z.object({
    id, title: text(120), description: text(1000), capabilities: z.array(text(100)).max(12), dependsOn: z.array(id).max(11),
  }).strict()).min(1).max(planningLimits.workstreams),
  roles: z.array(z.object({
    id, title: text(100), responsibilities: text(600),
  }).strict()).min(1).max(planningLimits.roles),
  deliverables: z.array(z.object({
    id, title: text(180), workstreamId: id, roleId: id, acceptanceCriteria: z.array(text(280)).min(1).max(6),
  }).strict()).min(1).max(planningLimits.deliverables),
  milestones: z.array(z.object({
    id, title: text(120), description: text(600), dependsOn: z.array(id).max(11),
    deliverableIds: z.array(id).min(1).max(planningLimits.deliverables), dueDate: z.iso.date().nullable(),
  }).strict()).min(1).max(planningLimits.milestones),
  risks: z.array(z.object({ id, description: text(280), mitigation: text(400) }).strict()).max(planningLimits.risks),
};

export const planSectionSchema = z.enum(["overview", "workstreams", "roles", "deliverables", "milestones", "risks"]);
export type PlanSection = z.infer<typeof planSectionSchema>;
export const planSections = planSectionSchema.options;
export const planLabels: Record<PlanSection, string> = {
  overview: "Overview", workstreams: "Workstreams", roles: "Roles", deliverables: "Deliverables", milestones: "Milestones", risks: "Risks",
};

export const projectPlanSchema = z.object(sections).strict().superRefine((plan, ctx) => {
  const issue = (path: PropertyKey[], message: string) => ctx.addIssue({ code: "custom", path, message });
  const ids = new Set<string>();
  for (const section of planSections) {
    if (section === "overview") continue;
    for (const [index, item] of plan[section].entries()) {
      if (ids.has(item.id)) issue([section, index, "id"], "Each plan item needs a unique ID.");
      ids.add(item.id);
    }
  }
  const streamIds = new Set(plan.workstreams.map(item => item.id));
  const roleIds = new Set(plan.roles.map(item => item.id));
  const deliverables = new Map(plan.deliverables.map(item => [item.id, item]));
  for (const [index, item] of plan.deliverables.entries()) {
    if (!streamIds.has(item.workstreamId)) issue(["deliverables", index, "workstreamId"], "Choose an existing workstream.");
    if (!roleIds.has(item.roleId)) issue(["deliverables", index, "roleId"], "Choose an existing responsible role.");
  }
  for (const section of ["workstreams", "milestones"] as const) {
    const earlier = new Set<string>();
    for (const [index, item] of plan[section].entries()) {
      if (item.dependsOn.some(ref => !earlier.has(ref)) || new Set(item.dependsOn).size !== item.dependsOn.length) {
        issue([section, index, "dependsOn"], "Dependencies must be distinct items listed earlier in this section.");
      }
      earlier.add(item.id);
    }
  }
  const scheduled = new Map<string, number>();
  const milestoneDates = new Map<string, string>();
  for (const [index, item] of plan.milestones.entries()) {
    if (item.dueDate) {
      const date = item.dueDate;
      if (item.dependsOn.some(ref => (milestoneDates.get(ref) ?? "") > date)) {
        issue(["milestones", index, "dueDate"], "A milestone cannot be due before a dependency.");
      }
      milestoneDates.set(item.id, date);
    }
    for (const ref of item.deliverableIds) {
      if (!deliverables.has(ref)) issue(["milestones", index, "deliverableIds"], "Choose deliverables from this plan.");
      if (scheduled.has(ref)) issue(["milestones", index, "deliverableIds"], "Schedule each deliverable in exactly one milestone.");
      scheduled.set(ref, index);
    }
  }
  for (const [index, item] of plan.deliverables.entries()) {
    if (!scheduled.has(item.id)) issue(["deliverables", index], "Schedule this deliverable in a milestone.");
  }
  // A dependent stream can share a milestone with its prerequisite, but cannot deliver before it.
  const lastByStream = new Map<string, number>();
  for (const item of plan.deliverables) {
    lastByStream.set(item.workstreamId, Math.max(lastByStream.get(item.workstreamId) ?? -1, scheduled.get(item.id) ?? -1));
  }
  const streams = new Map(plan.workstreams.map(item => [item.id, item]));
  for (const [index, item] of plan.deliverables.entries()) {
    if (streams.get(item.workstreamId)?.dependsOn.some(ref => (lastByStream.get(ref) ?? -1) > (scheduled.get(item.id) ?? -1))) {
      issue(["deliverables", index], "Schedule this deliverable at or after its workstream dependencies.");
    }
  }
});

export type ProjectPlan = z.infer<typeof projectPlanSchema>;
export const scopeAnswersSchema = z.array(z.object({
  question: text(240), answer: z.string().trim().max(1000),
}).strict()).max(12);
export type ScopeAnswers = z.infer<typeof scopeAnswersSchema>;

export function replacePlanSectionSchema(section: PlanSection, current: ProjectPlan) {
  return z.object({ [section]: sections[section] }).strict().transform(value => ({ ...current, ...value })).pipe(projectPlanSchema);
}
