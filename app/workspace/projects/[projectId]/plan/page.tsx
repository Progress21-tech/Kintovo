import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { canUseScopeAi } from "@/server/gemini";
import { loadPlanningState } from "@/server/project-planning";
import { planLabels, projectPlanSchema, type PlanSection, type ProjectPlan } from "@/server/project-plan-schema";
import { ClarificationForm, ProjectPlanEditor } from "./PlanningForms";
import "./planning.css";

export const maxDuration = 60;
const sourceLabels: Record<string, string> = { RULES: "Starting plan", AI_DRAFT: "AI draft", EDITED: "Edited plan", APPROVED: "Approved plan" };

export default async function ProjectPlanningPage({ params, searchParams }: {
  params: Promise<{ projectId: string }>; searchParams: Promise<{ version?: string }>;
}) {
  const user = await requireUser();
  const { projectId } = await params;
  const { version } = await searchParams;
  const state = await loadPlanningState(projectId, user.id);
  if (!state) notFound();
  const base = `/workspace/projects/${projectId}`;
  const versions = await db.planVersion.findMany({
    where: { projectId }, orderBy: { number: "desc" }, take: 100,
    select: { id: true, number: true, source: true, section: true, createdAt: true },
  });
  const selected = version ? await db.planVersion.findFirst({ where: { id: version, projectId } }) : undefined;
  if (version && !selected) notFound();
  const editable = !selected && state.editable;
  const snapshot = selected ?? state.current;
  return <main className="app-main">
    <PageHeader eyebrow="Project planning" title={state.project.title} description={snapshot ? `${sourceLabels[snapshot.source]} · Version ${snapshot.number}` : "Plan from the saved brief"} action={<Link className="button button-secondary" href={base}>Back to brief</Link>} />
    <div className="dashboard-grid project-workspace-grid">
      <div className="project-main-column">
        {!selected && <section className="panel"><div className="panel-header"><h2>Clarify the brief</h2></div>
          <div className="panel-content">
            <p className="review-objective">{state.brief.objective}</p>
            {editable ? <ClarificationForm key={JSON.stringify([state.answers, state.note])} projectId={projectId} revision={state.revision} answers={state.answers} summary={state.note} />
              : <><dl>{state.answers.filter(item => item.answer).map(item => <div key={item.question}><dt>{item.question}</dt><dd>{item.answer}</dd></div>)}</dl>{state.note && <p>{state.note}</p>}</>}
          </div>
        </section>}
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="panel-header"><h2>{snapshot?.source === "APPROVED" ? "Approved planning scope" : "Project plan"}</h2></div>
          <div className="panel-content">
            {editable ? <ProjectPlanEditor key={state.current?.id ?? state.revision} projectId={projectId} revision={state.revision} plan={state.plan} versionNumber={state.current?.number} canUseAi={canUseScopeAi(user.email)} />
              : <PlanReadOnly plan={selected ? projectPlanSchema.parse(selected.plan) : state.plan} />}
          </div>
        </section>
      </div>
      <aside className="project-aside-column">
        <section className="panel"><div className="panel-header"><h2>Plan versions</h2></div><div className="panel-content">
          {selected && <Link className="text-link" href={`${base}/plan`}>Return to current plan</Link>}
          {versions.length ? <ul className="planning-versions">{versions.map(item => <li key={item.id}>
            <Link className="text-link" href={`${base}/plan?version=${item.id}`} aria-current={item.id === snapshot?.id ? "true" : undefined}>Version {item.number} · {sourceLabels[item.source]}</Link>
            <small>{item.section ? `${planLabels[item.section as PlanSection]} · ` : ""}{item.createdAt.toLocaleDateString("en-NG", { timeZone: "Africa/Lagos" })}</small>
          </li>)}</ul> : <p className="field-note">Saved drafts and edits will appear here.</p>}
        </div></section>
      </aside>
    </div>
  </main>;
}

function PlanReadOnly({ plan }: { plan: ProjectPlan }) {
  const workstreams = new Map(plan.workstreams.map(item => [item.id, item.title]));
  const roles = new Map(plan.roles.map(item => [item.id, item.title]));
  const deliverables = new Map(plan.deliverables.map(item => [item.id, item.title]));
  const milestones = new Map(plan.milestones.map(item => [item.id, item.title]));
  return <>
    <section className="planning-section"><h3>Overview</h3><p>{plan.overview}</p></section>
    <section className="planning-section"><h3>Workstreams</h3><ol>{plan.workstreams.map(item => <li key={item.id}>
      <strong>{item.title}</strong><p>{item.description}</p>
      {item.capabilities.length > 0 && <p className="field-note">Capabilities {item.capabilities.join(", ")}</p>}
      {item.dependsOn.length > 0 && <p className="field-note">Follows {item.dependsOn.map(id => workstreams.get(id)).join(", ")}</p>}
    </li>)}</ol></section>
    <section className="planning-section"><h3>Roles</h3><ul>{plan.roles.map(item => <li key={item.id}><strong>{item.title}</strong><p>{item.responsibilities}</p></li>)}</ul></section>
    <section className="planning-section"><h3>Deliverables</h3><ul>{plan.deliverables.map(item => <li key={item.id}>
      <strong>{item.title}</strong><p>Workstream {workstreams.get(item.workstreamId)} · Responsible role {roles.get(item.roleId)}</p>
      <ul>{item.acceptanceCriteria.map((criterion, index) => <li key={index}>{criterion}</li>)}</ul>
    </li>)}</ul></section>
    <section className="planning-section"><h3>Milestones</h3><ol>{plan.milestones.map(item => <li key={item.id}>
      <strong>{item.title}</strong>{item.dueDate && <small> · <time dateTime={item.dueDate}>{item.dueDate}</time></small>}
      <p>{item.description}</p><p>{item.deliverableIds.map(id => deliverables.get(id)).join(", ")}</p>
      {item.dependsOn.length > 0 && <p className="field-note">Follows {item.dependsOn.map(id => milestones.get(id)).join(", ")}</p>}
    </li>)}</ol></section>
    <section className="planning-section"><h3>Risks</h3>{plan.risks.length ? <ul>{plan.risks.map(item => <li key={item.id}><strong>{item.description}</strong><p>{item.mitigation}</p></li>)}</ul> : <p className="field-note">No risks recorded.</p>}</section>
  </>;
}
