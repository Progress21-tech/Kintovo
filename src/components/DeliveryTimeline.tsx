type DeliveryStep = {
  id: string;
  title: string;
  owner?: string;
  date: string;
  status: string;
};

export function DeliveryTimeline({ steps, example = false }: { steps: DeliveryStep[]; example?: boolean }) {
  if (!steps.length) return null;
  const approved = steps.filter(step => step.status === "APPROVED").length;
  return <section className="delivery-timeline" aria-label="Milestone timeline">
    <div className="timeline-heading">
      <h2>Milestones</h2>
      <span>{approved} of {steps.length} approved</span>
    </div>
    <progress aria-label="Approved milestones" value={approved} max={steps.length} />
    {!example && <p className="field-note">Select a milestone to see its requirements and review history.</p>}
    <ol>
      {steps.map(step => {
        const tone = step.status === "APPROVED" ? "green" : step.status === "NOT_STARTED" ? "" :
          ["IN_REVIEW", "REVISION_REQUESTED", "DISPUTED", "SUBMITTED"].includes(step.status) ? "amber" : "blue";
        const label = step.status.replaceAll("_", " ").toLowerCase();
        const content = <>
          <span className="timeline-date">{step.date}</span>
          <span><strong>{step.title}</strong>{step.owner && <small>{step.owner}</small>}</span>
          <span className={`status-pill ${tone}`}>{label.charAt(0).toUpperCase() + label.slice(1)}</span>
        </>;
        return <li key={step.id}>{example ? <div>{content}</div> : <a href={`#milestone-${step.id}`}>{content}</a>}</li>;
      })}
    </ol>
  </section>;
}
