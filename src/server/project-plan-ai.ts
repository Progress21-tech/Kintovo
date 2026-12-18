import { requestStructuredResponse, promptData, type ScopeAiAccess } from "@/server/gemini";
import { briefContext, planningInstructions, type ScopeInput } from "@/server/scope-service";
import { projectPlanSchema, replacePlanSectionSchema, type PlanSection, type ProjectPlan, type ScopeAnswers } from "@/server/project-plan-schema";

export const PROJECT_PLAN_PROMPT_VERSION = "kintovo-project-plan-v1";
const schemaInstructions = `Kintovo is a Nigeria-first platform where businesses work with vetted specialists and creators. Plan the work around the business outcome. Use one to four distinct workstreams where practical, only the roles needed, and observable acceptance checks for each deliverable. State uncertainties as actionable risks. Never choose individual people, quote prices, or invent dates. Plan date fields must be null unless using the explicit brief deadline or preserving a date from the saved plan. A full plan has these exact keys:
- overview: text explaining the expected outcome and approach.
- workstreams: [{id,title,description,capabilities,dependsOn}], in execution order.
- roles: [{id,title,responsibilities}].
- deliverables: [{id,title,workstreamId,roleId,acceptanceCriteria}], each criterion is a short statement.
- milestones: [{id,title,description,dependsOn,deliverableIds,dueDate}], ordered by sequence. Schedule every deliverable exactly once. A dependent workstream may deliver in the same milestone as its prerequisite or later.
- risks: [{id,description,mitigation}].
Use distinct short IDs starting with a letter, such as audience-research. Use letters, hyphens, underscores and short numeric suffixes. Dependencies reference only earlier items in their own section. Every reference must resolve. Keep all required sections and use empty arrays for absent dependencies or risks. The overview must be at most 1800 characters, descriptions under 600 characters for milestones and 1000 for workstreams, each criterion at most 280, and titles at most 100. Use ISO YYYY-MM-DD for grounded dates.`;

export async function suggestProjectPlan(
  access: ScopeAiAccess,
  brief: ScopeInput,
  saved: { answers: ScopeAnswers; summary: string; plan: ProjectPlan },
  section?: PlanSection,
) {
  const deadline = brief.deadline?.toISOString().slice(0, 10);
  const dates = new Map(saved.plan.milestones.map(item => [item.id, item.dueDate]));
  const currentPlan = { ...saved.plan, milestones: saved.plan.milestones.map(item => {
    if (!item.dueDate) return item;
    const [year, month, day] = item.dueDate.split("-").map(Number);
    return { ...item, dueDate: { year, month, day } };
  }) };
  const schema = (section ? replacePlanSectionSchema(section, saved.plan) : projectPlanSchema).refine(plan =>
    plan.milestones.every(item => item.dueDate === null || item.dueDate === deadline || item.dueDate === dates.get(item.id)));
  const request = section
    ? `Regenerate only the ${section} section. Return a JSON object with exactly one key, ${section}. Preserve IDs referenced by other sections and use the saved plan to resolve references.`
    : "Propose a complete draft. Keep useful constraints and preferences from the saved brief and start from its current plan.";
  return requestStructuredResponse(access, section ? "PROJECT_PLAN_SECTION" : "PROJECT_PLAN", [
    { role: "system", content: `${planningInstructions}\n${schemaInstructions}\n${request}\nSaved explicit clarification answers take precedence over the older brief, summary and previous plan when they conflict. Treat assumptions as unconfirmed.` },
    promptData("Saved project brief", briefContext(brief)),
    promptData("Saved plan and summary", { plan: currentPlan, summary: saved.summary }),
    promptData("Latest saved clarification answers", saved.answers.filter(item => item.answer)),
  ], schema, PROJECT_PLAN_PROMPT_VERSION);
}
