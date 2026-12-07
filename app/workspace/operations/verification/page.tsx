import { SubmitButton } from "@/components/SubmitButton";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { verificationsAwaitingReview } from "@/server/finance/kyc";
import { decideVerificationAction } from "./actions";

const REASON: Record<string, string> = {
  NAME_MISMATCH: "The name on the ID didn't match the account name.",
  NO_NAME_RETURNED: "The provider returned no name to compare.",
  TOO_MANY_ATTEMPTS: "Three ID numbers weren't found.",
  ID_BLOCKED: "The BVN is blocked or watchlisted (provider code 07).",
  LIVENESS_BORDERLINE: "The face check's confidence was in the review band.",
  FACE_MATCH_REQUIRED: "ID and liveness passed. Confirm the person is the ID's holder (no automatic face match against the ID photo yet).",
  ID_ALREADY_USED: "This BVN/NIN was already used by another account.",
  SUBMITTER_NOT_LISTED_DIRECTOR: "The submitter's verified name doesn't match any CAC director.",
  NO_DIRECTORS_RETURNED: "CAC returned no directors to match the submitter against.",
  NAME_CHANGED_AFTER_VERIFICATION: "The business was renamed after KYB.",
  SCREENING_MATCH: "AML/PEP/sanctions screening returned a possible match.",
  RECENTLY_VERIFIED_ELSEWHERE: "The provider said this ID was verified recently (code 08).",
  UNRECOGNISED_RESPONSE: "The provider returned an unrecognised response.",
  COMPANY_NAME_MISMATCH: "The CAC company name didn't match the business name.",
  COMPANY_NOT_ACTIVE: "CAC doesn't show the company as active.",
};

/**
 * Stage 5B: the review queue for financial verifications (platform admins). Only statuses and
 * the check history exist to show: Kintovo stores no identity numbers, documents or photos.
 */
export default async function VerificationReviewPage() {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN") redirect("/workspace");
  const queue = await verificationsAwaitingReview(100);
  const [users, orgs] = await Promise.all([
    db.user.findMany({ where: { id: { in: queue.flatMap((v) => (v.userId ? [v.userId] : [])) } }, select: { id: true, name: true, email: true } }),
    db.organisation.findMany({ where: { id: { in: queue.flatMap((v) => (v.organisationId ? [v.organisationId] : [])) } }, select: { id: true, name: true } }),
  ]);
  const who = (v: (typeof queue)[number]) => v.userId ? (() => { const u = users.find((x) => x.id === v.userId); return u ? `${u.name} · ${u.email}` : "Unknown person"; })() : orgs.find((o) => o.id === v.organisationId)?.name ?? "Unknown business";

  return <main className="app-main">
    <PageHeader eyebrow="Administration" title="Verification review" description="Financial verifications the automatic checks couldn't decide. Your decision and reason are recorded in the check history and the audit log." action={<span className="status-pill amber">{queue.length} waiting</span>} />
    <section className="review-list">{queue.length ? queue.map((v) => <article className="panel review-card" key={v.id}>
      <div className="panel-header"><div><h2>{who(v)}</h2><span className="field-note">{v.kind === "INDIVIDUAL_KYC" ? "Individual (KYC)" : "Business (KYB)"} · {v.environment === "SANDBOX" ? "sandbox test data" : v.environment ?? "no provider"} · since {v.updatedAt.toLocaleString("en-NG")}</span></div><span className="status-pill amber">{v.status.replaceAll("_", " ")}</span></div>
      <div className="panel-content">
        <p className="notice">{v.reasonCode ? REASON[v.reasonCode] ?? v.reasonCode : "No reason recorded."}</p>
        {v.level && <p className="field-note">Checks passed so far: {v.level}</p>}
        <ul className="review-history">{v.checks.map((check, index) => <li key={index}><div><strong>{check.checkType.replaceAll("_", " ")} · {check.outcome.replaceAll("_", " ")}</strong><small>{check.createdAt.toLocaleString("en-NG")}{check.reasonCode ? ` · ${check.reasonCode}` : ""}{check.confidence !== null ? ` · confidence ${check.confidence}` : ""}{check.riskLevel ? ` · risk ${check.riskLevel}` : ""}</small></div></li>)}</ul>
        <form action={decideVerificationAction} className="review-decision-form">
          <input type="hidden" name="verificationId" value={v.id} />
          <label>Decision<select name="decision" required defaultValue="">
            <option disabled value="">Choose a decision</option>
            <option value="VERIFIED">Verify: the evidence is sufficient</option>
            <option value="NOT_STARTED">Reopen: let them try again</option>
            <option value="RESTRICTED">Restrict: block new financial actions</option>
            <option value="REJECTED">Reject</option>
          </select></label>
          <label>Reason<textarea name="note" required minLength={5} maxLength={500} placeholder="What you checked and why you decided this" /></label>
          <SubmitButton className="button button-primary" pendingLabel="Recording decision…">Record decision</SubmitButton>
        </form>
      </div>
    </article>) : <p className="field-note">Nothing is waiting for review.</p>}</section>
    <p className="legal-note">A provider&apos;s &quot;verified&quot; result is evidence, not a legal conclusion. Decide using Kintovo&apos;s approved verification policy once it is approved; until then this queue holds sandbox test data only.</p>
  </main>;
}
