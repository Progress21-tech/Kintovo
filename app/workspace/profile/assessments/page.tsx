import { SubmitButton } from "@/components/SubmitButton";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { submitAssessment } from "@/app/workspace/operations/assessments/actions";
import { safeExternalHref } from "@/lib/safe-href";

const nextStep = {
  NOT_STARTED: "Complete the work below, then share your evidence link.",
  SUBMITTED: "Operations has your evidence. Your score and feedback will appear here after review.",
  IN_REVIEW: "Operations is reviewing your evidence.",
  EXPIRED: "This assessment has expired. Check your notifications for any new assignment.",
  APPROVED: "Your assessment has been approved.",
  REJECTED: "Read the feedback below before your next assessment.",
} as const;

export default async function ProfessionalAssessmentsPage() {
  const user = await requireUser();
  const profile = await db.professionalProfile.findUnique({ where: { userId: user.id }, select: { id: true, expertiseLevel: true } });
  const assessments = profile ? await db.skillsAssessment.findMany({ where: { professionalProfileId: profile.id }, orderBy: { createdAt: "desc" }, take: 100 }) : [];
  return <main className="app-main"><PageHeader eyebrow="Professional profile" title="Skills assessments" description={`Your current specialist level is ${profile?.expertiseLevel.replaceAll("_", " ") ?? "LEVEL 1"}. An approved assessment may move you up one level, increasing the applicable fee ceilings.`} />
    {assessments.length ? <section className="review-list">{assessments.map((assessment) => <article className="panel" key={assessment.id}><div className="panel-header"><div><h2>{assessment.title}</h2><span className="field-note">{assessment.category} · {assessment.status.replaceAll("_", " ")}</span></div>{assessment.score !== null && <span className="status-pill">{assessment.score}/100</span>}</div><div className="panel-content"><p className="notice">{nextStep[assessment.status]}</p><p>{assessment.instructions}</p><p className="field-note">Skills: {assessment.requiredSkills.join(" · ")}</p>{assessment.reviewerNote && <p className="notice">Reviewer feedback: {assessment.reviewerNote}</p>}{assessment.status === "NOT_STARTED" && <form action={submitAssessment} className="form-stack"><input type="hidden" name="assessmentId" value={assessment.id} /><label>Evidence link<input type="url" name="submittedEvidenceUrl" required placeholder="https://…" /></label><SubmitButton className="button button-primary button-small" pendingLabel="Submitting evidence…">Submit for review</SubmitButton><small className="field-note">Only submit a link you are comfortable sharing with authorised reviewers. Private uploads are not enabled.</small></form>}{assessment.submittedEvidenceUrl && <p><a href={safeExternalHref(assessment.submittedEvidenceUrl) ?? undefined} target="_blank" rel="noreferrer">Open submitted evidence</a></p>}</div></article>)}</section> : <section className="panel empty-state"><div><h2>No assigned assessments</h2><p>Operations will notify you if a practical assessment is requested for your profile.</p></div></section>}
  </main>;
}
