import { planningLimits, projectPlanSchema, type ProjectPlan } from "@/server/project-plan-schema";
import { suggestWorkstreams } from "@/server/scoping";

type SeedStream = { name: string; description: string; capabilities: string[]; recommendedRoles: string[]; deliverables: string[] };

export function seedProjectPlan(objective: string, existing: SeedStream[]): ProjectPlan {
  const starting = existing.length ? existing : suggestWorkstreams(objective);
  const streams = starting.slice(0, planningLimits.workstreams);
  const plan: ProjectPlan = {
    overview: objective.slice(0, 1800), workstreams: [], roles: [], deliverables: [], milestones: [], risks: [{
      id: "risk-scope", description: "Unconfirmed requirements can delay review.",
      mitigation: "Confirm the intended outcome, required inputs and review criteria with the business before starting.",
    }],
  };
  for (const [index, stream] of streams.entries()) {
    const number = index + 1;
    const workstreamId = `workstream-${number}`;
    const roleId = `role-${number}`;
    plan.workstreams.push({ id: workstreamId, title: stream.name, description: stream.description, capabilities: stream.capabilities, dependsOn: [] });
    plan.roles.push({ id: roleId, title: stream.recommendedRoles[0] || "Workstream lead", responsibilities: `Own delivery and prepare outputs for review for ${stream.name}.` });
    // Leave one deliverable slot for each remaining stream.
    const capacity = planningLimits.deliverables - plan.deliverables.length - (streams.length - number);
    const titles = stream.deliverables.length ? stream.deliverables.slice(0, capacity) : [`${stream.name} handover`.slice(0, 180)];
    const deliverableIds = titles.map(title => {
      const id = `deliverable-${plan.deliverables.length + 1}`;
      plan.deliverables.push({ id, title, workstreamId, roleId, acceptanceCriteria: [
        `Present ${title.toLowerCase()} in a format the business can review. Include source material and flag unresolved decisions where applicable.`,
      ] });
      return id;
    });
    plan.milestones.push({ id: `milestone-${number}`, title: stream.name, description: `Review the ${stream.name.toLowerCase()} outputs before moving on.`, dependsOn: [], deliverableIds, dueDate: null });
  }
  return projectPlanSchema.parse(plan);
}
