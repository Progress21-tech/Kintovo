"use client";

import { useActionState, useState } from "react";
import { saveWorkstreamEdits } from "@/app/workspace/actions";

export type EditableStream = {
  id?: string; name: string; description: string; capabilities: string[];
  recommendedRoles: string[]; deliverables: string[]; dependencies: string[];
  assumptions: string[]; rationale?: string | null;
};

function splitLines(value: string) { return value.split("\n").map((item) => item.trim()).filter(Boolean); }
function splitList(value: string) { return value.split(",").map((item) => item.trim()).filter(Boolean); }

export function PlanEditor({ projectId, streams: initialStreams, editable = true, readOnlyNote = "The scope is locked after submission. Ask Kintovo operations to reopen the brief if it needs corrections." }: { projectId: string; streams: EditableStream[]; editable?: boolean; readOnlyNote?: string }) {
  const [state, action, pending] = useActionState(saveWorkstreamEdits, {});
  const [streams, setStreams] = useState(() => initialStreams.map((stream, index) => ({
    ...stream, key: stream.id ?? `initial-${index}`,
    recommendedRoles: stream.recommendedRoles.join(", "), capabilities: stream.capabilities.join(", "),
    deliverables: stream.deliverables.join("\n"), dependencies: stream.dependencies.join("\n"), assumptions: stream.assumptions.join("\n"),
  })));
  const [edited, setEdited] = useState(false);
  // Preserve separators in the editor. Normalise lists only in the submitted payload.
  const planPayload = streams.map((stream) => ({
    id: stream.id, name: stream.name, description: stream.description, rationale: stream.rationale,
    recommendedRoles: splitList(stream.recommendedRoles), capabilities: splitList(stream.capabilities),
    deliverables: splitLines(stream.deliverables), dependencies: splitLines(stream.dependencies), assumptions: splitLines(stream.assumptions),
  }));
  type EditableField = "name" | "description" | "capabilities" | "recommendedRoles" | "deliverables" | "dependencies" | "assumptions";
  function update(index: number, field: EditableField, value: string) {
    setEdited(true);
    setStreams((current) => current.map((stream, i) => i === index ? { ...stream, [field]: value } : stream));
  }
  function addStream() {
    const key = crypto.randomUUID();
    setStreams((current) => [...current, {
      key, name: "", description: "", capabilities: "", recommendedRoles: "",
      deliverables: "", dependencies: "", assumptions: "", rationale: "",
    }]);
    setEdited(true);
  }
  function removeStream(index: number) {
    if (!window.confirm(`Remove ${streams[index].name || "this workstream"} from the draft plan?`)) return;
    setStreams((current) => current.filter((_, i) => i !== index));
    setEdited(true);
  }
  if (!editable) return <div className="panel-content">
    {initialStreams.length ? <div className="workstream-list">{initialStreams.map((stream, index) => <article className="workstream workstream-readonly" key={stream.id ?? index}>
      <span className="mini-label">Workstream {index + 1}</span>
      <h3>{stream.name}</h3>
      <p>{stream.description}</p>
      {stream.recommendedRoles.length > 0 && <div className="talent-tags">{stream.recommendedRoles.map((role) => <span className="chip" key={role}>{role}</span>)}</div>}
      {stream.deliverables.length > 0 && <><span className="mini-label">Deliverables</span><ul>{stream.deliverables.map((item) => <li key={item}>{item}</li>)}</ul></>}
      {stream.dependencies.length > 0 && <p className="field-note">Depends on: {stream.dependencies.join("; ")}</p>}
      {stream.rationale && <p className="field-note">Why suggested: {stream.rationale}</p>}
    </article>)}</div> : <p className="field-note">No workstreams were recorded for this brief.</p>}
    <p className="field-note" style={{ marginTop: 12 }}>{readOnlyNote}</p>
  </div>;
  return <form action={action} onSubmit={() => setEdited(false)} className="panel-content">
    <input type="hidden" name="projectId" value={projectId} />
    <input type="hidden" name="plan" value={JSON.stringify(planPayload)} />
    {streams.length ? <div className="workstream-list">{streams.map((stream, index) => <fieldset className="workstream workstream-editor" key={stream.key} disabled={pending}>
      <legend>Workstream {index + 1}</legend>
      <label>Name<input value={stream.name} onChange={(event) => update(index, "name", event.target.value)} required minLength={2} maxLength={120} /></label>
      <label>Description<textarea value={stream.description} onChange={(event) => update(index, "description", event.target.value)} required minLength={2} maxLength={1000} /></label>
      <label>Recommended roles (comma separated)<input value={stream.recommendedRoles} onChange={(event) => update(index, "recommendedRoles", event.target.value)} maxLength={800} /></label>
      <label>Capabilities (comma separated)<input value={stream.capabilities} onChange={(event) => update(index, "capabilities", event.target.value)} maxLength={1000} /></label>
      <label>Draft deliverables (one per line)<textarea value={stream.deliverables} onChange={(event) => update(index, "deliverables", event.target.value)} maxLength={2000} /></label>
      <label>Dependencies<textarea value={stream.dependencies} onChange={(event) => update(index, "dependencies", event.target.value)} maxLength={1200} /></label>
      <label>Assumptions<textarea value={stream.assumptions} onChange={(event) => update(index, "assumptions", event.target.value)} maxLength={1200} /></label>
      {stream.rationale && <p className="field-note">Why suggested: {stream.rationale}</p>}
      <button className="button button-secondary button-small" type="button" onClick={() => removeStream(index)}>Remove workstream</button>
    </fieldset>)}</div> : <p className="field-note">No workstreams yet. Add one based on the outcome you want.</p>}
    <div className="form-actions">
      <button className="button button-secondary" type="button" disabled={pending} onClick={addStream}>Add workstream</button>
      <button className="button button-primary" disabled={pending}>{pending ? "Saving…" : "Save scope plan"}</button>
    </div>
    {state.error && <p className="form-alert" role="alert" style={{ marginTop: 12 }}>{state.error}</p>}
    {!edited && !pending && state.success && <p className="form-success" role="status" style={{ marginTop: 12 }}>{state.success}</p>}
  </form>;
}
