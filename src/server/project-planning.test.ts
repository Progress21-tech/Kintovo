import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { planningExamples } from "./project-plan-examples";
import { projectPlanSchema, replacePlanSectionSchema, type ProjectPlan } from "./project-plan-schema";
import { seedProjectPlan } from "./seed-project-plan";

const brief = { objective: "Plan a fictional digital product launch and create an audience research plan.", targetMarket: "Nigeria" };
const baseline = seedProjectPlan(brief.objective, []);
const example = (content: unknown, promptTokens = 80, completionTokens = 120) => Response.json({
  choices: [{ message: { content: JSON.stringify(content) } }],
  usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens },
});

test("rejects unknown fields, duplicate IDs, forward dependencies, unscheduled and duplicated deliverables", () => {
  assert.equal(projectPlanSchema.safeParse(baseline).success, true);
  const [first, second] = baseline.milestones;
  const firstOutput = baseline.deliverables[0];
  const invalid = [
    { ...baseline, approved: true },
    { ...baseline, roles: [{ ...baseline.roles[0], id: first.id }] },
    { ...baseline, deliverables: [{ ...firstOutput, roleId: "missing" }, ...baseline.deliverables.slice(1)] },
    { ...baseline, milestones: [{ ...first, dependsOn: [second.id] }, second] },
    { ...baseline, milestones: [{ ...first, deliverableIds: first.deliverableIds.slice(1) }, second] },
    { ...baseline, milestones: [first, { ...second, deliverableIds: [...second.deliverableIds, firstOutput.id] }] },
    { ...baseline, milestones: [{ ...first, dueDate: "2027-02-01" }, { ...second, dueDate: "2027-01-01", dependsOn: [first.id] }] },
  ];
  for (const candidate of invalid) assert.equal(projectPlanSchema.safeParse(candidate).success, false);
});

test("validates a regenerated section against the saved plan without changing other sections", () => {
  const schema = replacePlanSectionSchema("roles", baseline);
  const roles = baseline.roles.map(item => ({ ...item, responsibilities: "Prepare evidence for the handover." }));
  assert.deepEqual(schema.parse({ roles }), { ...baseline, roles });
  assert.equal(schema.safeParse({ roles, overview: "Unexpected".repeat(2) }).success, false);
  assert.equal(schema.safeParse({ roles: roles.map(item => ({ ...item, id: `other-${item.id}` })) }).success, false);
});

const enabled = Boolean(process.env.DATABASE_URL) && process.env.SKIP_DB_TESTS !== "1";
describe("project planning (database and Gemini mock)", { skip: !enabled && "DATABASE_URL is not set" }, () => {
  let db: typeof import("./db").db;
  let planning: typeof import("./project-planning");
  let ai: typeof import("./project-plan-ai");
  let owner: { id: string; email: string };
  let member: { id: string; email: string };
  let outsider: { id: string; email: string };
  let organisationId: string;
  const env: Record<string, string> = {
    AI_API_KEY: "fixture-key", AI_API_BASE_URL: "", AI_MODEL: "gemini-plan-fixture",
    AI_PROVIDER: "gemini", AI_FALLBACK_MODELS: "", AI_PAID_PROJECT_CONFIRMED: "false",
    AI_DAILY_USER_LIMIT: "90", AI_DAILY_PLATFORM_LIMIT: "500",
  };
  const previous = new Map([...Object.keys(env), "AI_TESTER_EMAILS"].map(key => [key, process.env[key]]));
  const normalFetch = globalThis.fetch;

  before(async () => {
    ({ db } = await import("./db"));
    planning = await import("./project-planning");
    ai = await import("./project-plan-ai");
    const make = (name: string) => db.user.create({ data: { name, email: `${randomUUID()}@example.test`, passwordHash: "unused-fixture" } });
    [owner, member, outsider] = await Promise.all([make("Planner"), make("Observer"), make("Outsider")]);
    organisationId = (await db.organisation.create({ data: {
      name: "Planning fixture company",
      memberships: { create: [{ userId: owner.id, role: "PROJECT_MANAGER" }, { userId: member.id, role: "MEMBER" }] },
    } })).id;
    Object.assign(process.env, env, { AI_TESTER_EMAILS: owner.email });
    globalThis.fetch = async () => { throw Error("All Gemini calls must be mocked."); };
  });

  after(async () => {
    globalThis.fetch = normalFetch;
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    if (!organisationId) return;
    await db.aiRequest.deleteMany({ where: { userId: owner.id } });
    await db.auditLog.deleteMany({ where: { actorId: owner.id } });
    await db.organisation.delete({ where: { id: organisationId } });
    await db.user.deleteMany({ where: { id: { in: [owner.id, member.id, outsider.id] } } });
  });

  async function draft() {
    return db.project.create({ data: {
      title: "Fictional pilot", organisationId, createdById: owner.id,
      brief: { create: { ...brief, scopeQuestions: ["Which audience should the project prioritise?"] } },
    } });
  }

  test("scopes permissions, stores answers on the brief, and makes edits and approvals immutable versions", async () => {
    const project = await draft();
    assert.equal(await planning.loadPlanningState(project.id, outsider.id), null);
    assert.equal((await planning.loadPlanningState(project.id, member.id))?.editable, false);
    const initial = (await planning.loadPlanningState(project.id, owner.id))!;
    assert.ok("error" in await planning.changeProjectPlan(project.id, owner, initial.revision, { kind: "approve" }));
    assert.ok("error" in await planning.changeProjectPlan(project.id, member, initial.revision, { kind: "clarify", answers: ["Other"], note: "" }));
    assert.deepEqual(await planning.changeProjectPlan(project.id, owner, initial.revision, {
      kind: "clarify", answers: ["First-year students"], note: "Start with a small campus pilot.",
    }), { success: true });
    const saved = (await planning.loadPlanningState(project.id, owner.id))!;
    assert.equal(saved.current?.source, "RULES");
    assert.equal(saved.answers[0].answer, "First-year students");
    assert.equal(saved.note, "Start with a small campus pilot.");
    assert.match(saved.summary, /Which audience should the project prioritise\? First-year students/);
    assert.deepEqual((await db.projectBrief.findUniqueOrThrow({ where: { projectId: project.id } })).scopeAnswers, saved.answers);
    assert.ok("error" in await planning.changeProjectPlan(project.id, owner, initial.revision, { kind: "edit", plan: baseline }));

    const edited = { ...saved.plan, overview: "Test the product with first-year students and review the observed results." };
    assert.deepEqual(await planning.changeProjectPlan(project.id, owner, saved.revision, { kind: "edit", plan: edited }), { success: true });
    const latest = (await planning.loadPlanningState(project.id, owner.id))!;
    const approval = await Promise.all(Array.from({ length: 2 }, () => planning.changeProjectPlan(project.id, owner, latest.revision, { kind: "approve" })));
    assert.equal(approval.filter(item => "success" in item).length, 1);
    const converted = await db.project.findUniqueOrThrow({ where: { id: project.id }, include: {
      workstreams: true, milestones: { orderBy: { planPosition: "asc" }, include: { funding: true, compensationObligation: true } }, engagements: true,
      scopingSession: { include: { versions: { orderBy: { number: "asc" } } } },
    } });
    assert.equal(converted.status, "DRAFT");
    assert.equal(converted.engagements.length, 0);
    assert.deepEqual(converted.scopingSession?.versions.map(item => item.source), ["RULES", "EDITED", "APPROVED"]);
    assert.equal((converted.scopingSession?.versions[1].plan as ProjectPlan).overview, edited.overview);
    assert.deepEqual(converted.workstreams.map(item => item.name).sort(), edited.workstreams.map(item => item.title).sort());
    assert.deepEqual(converted.workstreams.map(item => item.capabilities.join(",")).sort(), edited.workstreams.map(item => item.capabilities.join(",")).sort());
    assert.deepEqual(converted.milestones.map(item => item.title), edited.milestones.map(item => item.title));
    for (const milestone of converted.milestones) {
      assert.ok(milestone.plannedVersionId && milestone.deliverables.length && milestone.acceptanceCriteria.length);
      assert.equal(milestone.sourceAgreementId, null);
      assert.equal(milestone.assignedProfileId, null);
      assert.equal(milestone.funding, null);
      assert.equal(milestone.compensationObligation, null);
      assert.equal(milestone.amount, 0);
    }
    await assert.rejects(db.milestone.update({ where: { id: converted.milestones[0].id }, data: { status: "APPROVED" } }));
    assert.equal((await planning.loadPlanningState(project.id, owner.id))?.editable, false);
  });

  test("regeneration uses saved clarifications, requires consent and rejects changes from stale responses", async t => {
    const project = await draft();
    const initial = (await planning.loadPlanningState(project.id, owner.id))!;
    await planning.changeProjectPlan(project.id, owner, initial.revision, { kind: "clarify", answers: ["Prioritise first-year volunteers"], note: "An older draft prioritised staff." });
    const saved = (await planning.loadPlanningState(project.id, owner.id))!;
    const mock = t.mock.method(globalThis, "fetch", async (url: string, init?: RequestInit) => {
      assert.match(url, /^https:\/\/generativelanguage.googleapis.com\//);
      const request = JSON.parse(String(init?.body)) as { messages: { role: string; content: string }[] };
      assert.match(request.messages[0].content, /take precedence/);
      assert.match(request.messages.at(-1)!.content, /Prioritise first-year volunteers/);
      assert.match(request.messages[2].content, /older draft prioritised staff/);
      return example({ overview: "Focus on first-year volunteers for the initial pilot." });
    });
    assert.ok("error" in await planning.changeProjectPlan(project.id, owner, saved.revision, { kind: "generate", section: "overview", consent: false }));
    assert.equal(mock.mock.callCount(), 0);
    assert.deepEqual(await planning.changeProjectPlan(project.id, owner, saved.revision, { kind: "generate", section: "overview", consent: true }), { success: true });
    const regenerated = (await planning.loadPlanningState(project.id, owner.id))!;
    assert.equal(regenerated.current?.source, "AI_DRAFT");
    assert.equal(regenerated.current?.section, "overview");
    assert.deepEqual(regenerated.plan.workstreams, saved.plan.workstreams);
    mock.mock.mockImplementationOnce(async () => {
      await db.project.update({ where: { id: project.id }, data: { status: "SUBMITTED" } });
      return example({ overview: "This response arrives after submission." });
    });
    assert.ok("error" in await planning.changeProjectPlan(project.id, owner, regenerated.revision, { kind: "generate", section: "overview", consent: true }));
    assert.equal(await db.planVersion.count({ where: { projectId: project.id } }), 2);
  });

  test("preserves grounded dates in prompts and rejects fabricated dates without changing the saved plan", async t => {
    const project = await draft();
    const current = (await planning.loadPlanningState(project.id, owner.id))!;
    const dated = current.plan.milestones.map(item => ({ ...item, dueDate: "2032-05-01" }));
    t.mock.method(globalThis, "fetch", async () => example({ milestones: dated }));
    assert.ok("error" in await planning.changeProjectPlan(project.id, owner, current.revision, { kind: "generate", section: "milestones", consent: true }));
    assert.equal(await db.planVersion.count({ where: { projectId: project.id } }), 0);
    const existing = current.plan.milestones.map(item => ({ ...item, dueDate: "2027-01-05" }));
    const mock = t.mock.method(globalThis, "fetch", async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { messages: { content: string }[] };
      assert.match(body.messages[2].content, /"dueDate":\{"year":2027,"month":1,"day":5\}/);
      return example({ milestones: existing });
    });
    const result = await ai.suggestProjectPlan({ userId: owner.id, email: owner.email, organisationId, consent: true }, brief, {
      answers: [], summary: "", plan: { ...current.plan, milestones: existing },
    }, "milestones");
    assert.ok("result" in result);
    assert.equal(mock.mock.callCount(), 1);
  });

  test("scores 12 briefs via mocked Gemini and records token counts and latency", async t => {
    const scores: string[] = [];
    const mock = t.mock.method(globalThis, "fetch", async () => { throw Error("Missing a reference response"); });
    for (const [name, objective, workstream, role, deliverable, criterion, risk, mitigation] of planningExamples) {
      const reference: ProjectPlan = {
        overview: objective,
        workstreams: [{ id: "work", title: workstream, description: `Plan and review ${workstream.toLowerCase()}.`, capabilities: [role], dependsOn: [] }],
        roles: [{ id: "owner", title: role, responsibilities: `Prepare ${deliverable.toLowerCase()} and document review results.` }],
        deliverables: [{ id: "output", title: deliverable, workstreamId: "work", roleId: "owner", acceptanceCriteria: [criterion] }],
        milestones: [{ id: "milestone", title: `${workstream} review`, description: "Check acceptance evidence with the business.", dependsOn: [], deliverableIds: ["output"], dueDate: null }],
        risks: [{ id: "risk", description: risk, mitigation }],
      };
      mock.mock.mockImplementationOnce(async () => example(reference, 150, 95));
      const input = { ...brief, objective };
      const result = await ai.suggestProjectPlan({ userId: owner.id, email: owner.email, organisationId, consent: true }, input, { answers: [], summary: "", plan: seedProjectPlan(objective, []) });
      assert.ok("result" in result, name);
      const output = result.result;
      const rubric = [
        output.overview === objective && output.workstreams.some(item => item.title === workstream),
        output.deliverables.some(item => item.title === deliverable && item.acceptanceCriteria.includes(criterion)),
        output.deliverables.every(item => output.roles.some(candidate => candidate.id === item.roleId && candidate.title === role)),
        output.milestones.every(item => item.dueDate === null) && output.milestones.some(item => item.deliverableIds.includes(output.deliverables[0].id)),
        output.risks.some(item => item.description === risk && item.mitigation === mitigation),
      ];
      const score = rubric.filter(Boolean).length;
      assert.equal(score, 5, name);
      scores.push(`${name} ${score}/5`);
    }
    const usage = await db.aiRequest.findMany({ where: { userId: owner.id, feature: "PROJECT_PLAN" }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    assert.equal(usage.length, planningExamples.length);
    assert.ok(usage.every(row => row.status === "SUCCEEDED" && row.promptTokens === 150 && row.completionTokens === 95 && row.latencyMs !== null));
    t.diagnostic(`${scores.join(", ")}. Mock latency ${Math.min(...usage.map(row => row.latencyMs!))}–${Math.max(...usage.map(row => row.latencyMs!))} ms. Fixture tokens 150 prompt and 95 completion per request.`);
  });
});
