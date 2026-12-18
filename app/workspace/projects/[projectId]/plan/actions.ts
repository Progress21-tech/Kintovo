"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/access";
import { changeProjectPlan } from "@/server/project-planning";
import { planSectionSchema, projectPlanSchema } from "@/server/project-plan-schema";

export type PlanningFeedback = { error?: string; success?: string };

export async function updateProjectPlanning(_state: PlanningFeedback, data: FormData): Promise<PlanningFeedback> {
  const user = await requireUser();
  const common = z.object({ projectId: z.string().min(1).max(70), revision: z.iso.datetime() });
  const operation = z.discriminatedUnion("kind", [
    common.extend({ kind: z.literal("clarify"), answers: z.array(z.string().trim().max(1000)).max(12), note: z.string().trim().max(1500) }),
    common.extend({ kind: z.literal("edit"), plan: projectPlanSchema }),
    common.extend({ kind: z.literal("generate"), section: planSectionSchema.optional(), consent: z.boolean() }),
    common.extend({ kind: z.literal("approve") }),
  ]);
  const kind = data.get("kind");
  let plan: unknown;
  if (kind === "edit") {
    const raw = data.get("plan");
    if (typeof raw !== "string" || raw.length > 150_000) return { error: "The plan is too large or missing." };
    try { plan = JSON.parse(raw); } catch { return { error: "The plan could not be read." }; }
  }
  const parsed = operation.safeParse({
    kind, projectId: data.get("projectId"), revision: data.get("revision"),
    answers: data.getAll("answer"), note: data.get("note"), plan,
    section: data.get("section") || undefined, consent: data.get("consent") === "on",
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue.path[0] === "plan" ? `${issue.path.slice(1).join(" · ")} ${issue.message}`.trim() : "Check the fields and try again." };
  }
  const outcome = await changeProjectPlan(parsed.data.projectId, user, parsed.data.revision, parsed.data);
  if ("error" in outcome) return { error: outcome.error };
  revalidatePath(`/workspace/projects/${parsed.data.projectId}`);
  revalidatePath(`/workspace/projects/${parsed.data.projectId}/plan`);
  return { success: parsed.data.kind === "approve" ? "Plan approved." : "Saved." };
}
