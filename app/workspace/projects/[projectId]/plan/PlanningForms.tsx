"use client";

import { useActionState, useEffect, useState, type ReactNode } from "react";
import { planningLimits, planLabels, planSections, type PlanSection, type ProjectPlan, type ScopeAnswers } from "@/server/project-plan-schema";
import { updateProjectPlanning } from "./actions";

type ProjectRevision = { projectId: string; revision: string };
type ListSection = Exclude<PlanSection, "overview">;

function PlanningForm({ projectId, revision, kind, label, section, children, blocked, onPending }: ProjectRevision & {
  kind: "clarify" | "edit" | "generate" | "approve"; label: string; section?: PlanSection; children?: ReactNode; blocked?: boolean; onPending?: (value: boolean) => void;
}) {
  const [state, action, pending] = useActionState(updateProjectPlanning, {});
  useEffect(() => { onPending?.(pending); }, [onPending, pending]);
  return <form action={action} className="form-section">
    <input type="hidden" name="projectId" value={projectId} />
    <input type="hidden" name="revision" value={revision} />
    <input type="hidden" name="kind" value={kind} />
    {section && <input type="hidden" name="section" value={section} />}
    <fieldset className="planning-fields" disabled={pending || blocked}>
      {children}
      {state.error && <p className="form-alert" role="alert">{state.error}</p>}
      {state.success && <p className="form-success" role="status">{state.success}</p>}
      <button className={kind === "edit" || kind === "approve" ? "button button-primary" : "button button-secondary"}>{pending ? "Working…" : label}</button>
    </fieldset>
  </form>;
}

export function ClarificationForm({ answers, summary, ...revision }: ProjectRevision & { answers: ScopeAnswers; summary: string }) {
  const [details, setDetails] = useState(answers.map(item => item.answer));
  const [note, setNote] = useState(summary);
  return <PlanningForm {...revision} kind="clarify" label="Save clarifications">
    {answers.map(({ question }, index) => <label key={question}>{question}
      <textarea name="answer" rows={2} maxLength={1000} value={details[index]} onChange={event => setDetails(details.map((value, position) => position === index ? event.target.value : value))} />
    </label>)}
    <label>Planning notes <span className="field-note">Optional. Add decisions or constraints you want carried into the next suggestion.</span>
      <textarea name="note" rows={3} maxLength={1500} value={note} onChange={event => setNote(event.target.value)} />
    </label>
  </PlanningForm>;
}

function TextField({ label, value, set, limit, long = false }: {
  label: string; value: string; set: (value: string) => void; limit: number; long?: boolean;
}) {
  const props = { value, maxLength: limit, minLength: 2, required: true, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(event.target.value) };
  return <label>{label}{long ? <textarea {...props} rows={3} /> : <input {...props} />}</label>;
}

function References({ label, value, options, set }: {
  label: string; value: string[]; options: { id: string; title: string }[]; set: (value: string[]) => void;
}) {
  return <fieldset className="planning-references"><legend>{label}</legend>
    {options.length ? options.map(option => <label key={option.id}><input type="checkbox" checked={value.includes(option.id)}
      onChange={event => set(event.target.checked ? [...value, option.id] : value.filter(id => id !== option.id))} />{option.title || "Untitled item"}</label>) : <small className="field-note">No options available.</small>}
  </fieldset>;
}

function Reference({ label, value, options, set }: {
  label: string; value: string; options: { id: string; title: string }[]; set: (value: string) => void;
}) {
  return <label>{label}<select required value={options.some(option => option.id === value) ? value : ""} onChange={event => set(event.target.value)}>
    <option value="">Choose an item</option>{options.map(option => <option key={option.id} value={option.id}>{option.title || "Untitled item"}</option>)}
  </select></label>;
}

function ListItem({ title, canRemove, index, length, move, remove, children }: {
  title: string; canRemove: boolean; index: number; length: number; move?: (offset: number) => void; remove: () => void; children: ReactNode;
}) {
  return <div className="planning-item">
    <div className="offer-heading"><h4>{title}</h4><div className="planning-buttons">
      {move && <><button type="button" className="button button-secondary button-small" disabled={index === 0} aria-label={`Move ${title} up`} onClick={() => move(-1)}>↑</button>
        <button type="button" className="button button-secondary button-small" disabled={index === length - 1} aria-label={`Move ${title} down`} onClick={() => move(1)}>↓</button></>}
      <button type="button" className="button button-secondary button-small" disabled={!canRemove} aria-label={`Remove ${title}`} onClick={remove}>Remove</button>
    </div></div>
    {children}
  </div>;
}

export function ProjectPlanEditor({ plan, versionNumber, canUseAi, ...revision }: ProjectRevision & {
  plan: ProjectPlan; versionNumber?: number; canUseAi: boolean;
}) {
  const [draft, setDraft] = useState(plan);
  const [requestingAi, setRequestingAi] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(plan);
  const payload = { ...draft, workstreams: draft.workstreams.map(item => ({ ...item, capabilities: item.capabilities.filter(value => value.trim()) })) };
  function setSection<K extends keyof ProjectPlan>(section: K, value: ProjectPlan[K]) {
    setDraft(current => ({ ...current, [section]: value }));
  }
  function add<K extends ListSection>(section: K, item: ProjectPlan[K][number]) {
    setDraft(current => ({ ...current, [section]: [...current[section], item] }));
  }
  function update<K extends ListSection>(section: K, item: ProjectPlan[K][number]) {
    setDraft(current => ({ ...current, [section]: current[section].map(existing => existing.id === item.id ? item : existing) }));
  }
  function remove(section: ListSection, id: string) {
    setDraft(current => ({
      ...current,
      workstreams: current.workstreams.filter(item => section !== "workstreams" || item.id !== id)
        .map(item => section === "workstreams" ? { ...item, dependsOn: item.dependsOn.filter(ref => ref !== id) } : item),
      roles: current.roles.filter(item => section !== "roles" || item.id !== id),
      deliverables: current.deliverables.filter(item => section !== "deliverables" || item.id !== id),
      milestones: current.milestones.filter(item => section !== "milestones" || item.id !== id).map(item => ({
        ...item,
        dependsOn: section === "milestones" ? item.dependsOn.filter(ref => ref !== id) : item.dependsOn,
        deliverableIds: section === "deliverables" ? item.deliverableIds.filter(ref => ref !== id) : item.deliverableIds,
      })),
      risks: current.risks.filter(item => section !== "risks" || item.id !== id),
    }));
  }
  function move(section: "milestones" | "workstreams", index: number, offset: number) {
    const reordered = [...draft[section]];
    [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
    if (section === "workstreams") setSection(section, reordered as ProjectPlan["workstreams"]);
    else setSection(section, reordered as ProjectPlan["milestones"]);
  }
  const id = (prefix: string) => `${prefix}-${crypto.randomUUID().replace(/\d/g, digit => String.fromCharCode(103 + Number(digit)))}`;
  const aiConsent = <label className="planning-check"><input type="checkbox" name="consent" required /> Send eligible plan details to Google Gemini</label>;
  return <>
    <PlanningForm {...revision} kind="edit" label="Save plan version" blocked={requestingAi}>
      <input type="hidden" name="plan" value={JSON.stringify(payload)} />
      <section className="planning-section" id="plan-overview"><h3>Overview</h3>
        <TextField label="Outcome and approach" value={draft.overview} set={value => setSection("overview", value)} limit={1800} long />
      </section>
      <section className="planning-section" id="plan-workstreams"><h3>Workstreams</h3>
        {draft.workstreams.map((item, index) => <ListItem key={item.id} index={index} length={draft.workstreams.length} title={`Workstream ${index + 1}`} canRemove={draft.workstreams.length > 1} move={offset => move("workstreams", index, offset)} remove={() => remove("workstreams", item.id)}>
          <TextField label="Workstream title" value={item.title} set={title => update("workstreams", { ...item, title })} limit={120} />
          <TextField label="Description" value={item.description} set={description => update("workstreams", { ...item, description })} limit={1000} long />
          <label>Capabilities <span className="field-note">One per line, up to twelve.</span><textarea rows={2} maxLength={1211} value={item.capabilities.join("\n")} onChange={event => update("workstreams", { ...item, capabilities: event.target.value.split("\n") })} /></label>
          <References label="Earlier workstreams this depends on" value={item.dependsOn} options={draft.workstreams.filter(option => option.id !== item.id && (draft.workstreams.indexOf(option) < index || item.dependsOn.includes(option.id)))} set={dependsOn => update("workstreams", { ...item, dependsOn })} />
        </ListItem>)}
        <button type="button" className="button button-secondary button-small" disabled={draft.workstreams.length >= planningLimits.workstreams} onClick={() => add("workstreams", { id: id("stream"), title: "", description: "", capabilities: [], dependsOn: [] })}>Add workstream</button>
      </section>
      <section className="planning-section" id="plan-roles"><h3>Roles</h3>
        {draft.roles.map((item, index) => <ListItem key={item.id} index={index} length={draft.roles.length} title={`Role ${index + 1}`} canRemove={draft.roles.length > 1} remove={() => remove("roles", item.id)}>
          <TextField label="Role title" value={item.title} set={title => update("roles", { ...item, title })} limit={100} />
          <TextField label="Responsibilities" value={item.responsibilities} set={responsibilities => update("roles", { ...item, responsibilities })} limit={600} long />
        </ListItem>)}
        <button type="button" className="button button-secondary button-small" disabled={draft.roles.length >= planningLimits.roles} onClick={() => add("roles", { id: id("role"), title: "", responsibilities: "" })}>Add role</button>
      </section>
      <section className="planning-section" id="plan-deliverables"><h3>Deliverables</h3>
        {draft.deliverables.map((item, index) => <ListItem key={item.id} index={index} length={draft.deliverables.length} title={`Deliverable ${index + 1}`} canRemove={draft.deliverables.length > 1} remove={() => remove("deliverables", item.id)}>
          <TextField label="Deliverable title" value={item.title} set={title => update("deliverables", { ...item, title })} limit={180} />
          <Reference label="Workstream" value={item.workstreamId} options={draft.workstreams} set={workstreamId => update("deliverables", { ...item, workstreamId })} />
          <Reference label="Responsible role" value={item.roleId} options={draft.roles} set={roleId => update("deliverables", { ...item, roleId })} />
          <label>Acceptance criteria <span className="field-note">One check per line, up to six.</span><textarea required rows={3} maxLength={1685} value={item.acceptanceCriteria.join("\n")} onChange={event => update("deliverables", { ...item, acceptanceCriteria: event.target.value.split("\n") })} /></label>
        </ListItem>)}
        <button type="button" className="button button-secondary button-small" disabled={draft.deliverables.length >= planningLimits.deliverables} onClick={() => add("deliverables", { id: id("deliverable"), title: "", workstreamId: "", roleId: "", acceptanceCriteria: [""] })}>Add deliverable</button>
      </section>
      <section className="planning-section" id="plan-milestones"><h3>Milestones</h3><p className="field-note">List milestones in delivery order. Schedule each deliverable in one milestone.</p>
        {draft.milestones.map((item, index) => <ListItem key={item.id} index={index} length={draft.milestones.length} title={`Milestone ${index + 1}`} canRemove={draft.milestones.length > 1} move={offset => move("milestones", index, offset)} remove={() => remove("milestones", item.id)}>
          <TextField label="Milestone title" value={item.title} set={title => update("milestones", { ...item, title })} limit={120} />
          <TextField label="Review goal" value={item.description} set={description => update("milestones", { ...item, description })} limit={600} long />
          <label>Target date (optional)<input type="date" value={item.dueDate ?? ""} onChange={event => update("milestones", { ...item, dueDate: event.target.value || null })} /></label>
          <References label="Earlier milestones this depends on" value={item.dependsOn} options={draft.milestones.filter(option => option.id !== item.id && (draft.milestones.indexOf(option) < index || item.dependsOn.includes(option.id)))} set={dependsOn => update("milestones", { ...item, dependsOn })} />
          <References label="Scheduled deliverables" value={item.deliverableIds} options={draft.deliverables} set={deliverableIds => update("milestones", { ...item, deliverableIds })} />
        </ListItem>)}
        <button type="button" className="button button-secondary button-small" disabled={draft.milestones.length >= planningLimits.milestones} onClick={() => add("milestones", { id: id("milestone"), title: "", description: "", dependsOn: [], deliverableIds: [], dueDate: null })}>Add milestone</button>
      </section>
      <section className="planning-section" id="plan-risks"><h3>Risks</h3>
        {draft.risks.map((item, index) => <ListItem key={item.id} index={index} length={draft.risks.length} title={`Risk ${index + 1}`} canRemove remove={() => remove("risks", item.id)}>
          <TextField label="Risk" value={item.description} set={description => update("risks", { ...item, description })} limit={280} long />
          <TextField label="Mitigation" value={item.mitigation} set={mitigation => update("risks", { ...item, mitigation })} limit={400} long />
        </ListItem>)}
        <button type="button" className="button button-secondary button-small" disabled={draft.risks.length >= planningLimits.risks} onClick={() => add("risks", { id: id("risk"), description: "", mitigation: "" })}>Add risk</button>
      </section>
    </PlanningForm>
    {canUseAi && <details className="workflow-details"><summary>Get a Gemini suggestion</summary>
      {dirty ? <p className="field-note">Save your changes before requesting a suggestion.</p> : <PlanningForm {...revision} kind="generate" label="Create AI draft" onPending={setRequestingAi}>
        <label>What should Gemini draft?<select name="section"><option value="">Entire plan</option>{planSections.map(section => <option key={section} value={section}>{planLabels[section]} only</option>)}</select></label>
        <p className="field-note">Gemini uses the saved brief, clarifications and plan. Keep confidential information out of AI requests. Suggestions are saved as new versions for review.</p>
        {aiConsent}
      </PlanningForm>}
    </details>}
    <section className="planning-section"><h3>Approve planning scope</h3>
      {versionNumber && !dirty ? <PlanningForm {...revision} kind="approve" blocked={requestingAi} label={`Approve version ${versionNumber}`}>
        <p className="field-note">Approval publishes this version to the brief and adds planning milestones. Professional assignments and agreements are handled separately.</p>
        <label className="planning-check"><input type="checkbox" required /> I have reviewed the workstreams, deliverables and milestones in this version.</label>
      </PlanningForm> : <p className="field-note">Save a plan version before approving.</p>}
    </section>
  </>;
}
