import { SubmitButton } from "@/components/SubmitButton";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { formatNaira, sandboxFeatures } from "@/server/finance/sandbox";
import { confirmSettlementAction, reconcileAction, refundAction, refundDuplicateAction, resolveRefundAction, syncAttemptAction, syncRefundAction } from "./actions";

const PILL: Record<string, string> = { SUCCEEDED: "green", PROCESSED: "green", FAILED: "amber", AMOUNT_MISMATCH: "amber", REVERSED: "amber", NEEDS_ATTENTION: "amber", UNCERTAIN: "amber", DUPLICATE: "amber" };

/** Stage 5B sandbox: finance view of Paystack collections (pay-after-approval only, never escrow). */
export default async function CollectionsPage() {
  const user = await requireUser();
  if (!["ADMIN", "FINANCE"].includes(user.platformRole)) redirect("/workspace");
  const features = sandboxFeatures(user);
  const header = <PageHeader eyebrow="Operations · Finance" title="Milestone collections" description="Payments businesses make for approved milestones through Paystack, with refunds and reconciliation. Pay-after-approval only; this is not escrow." action={<span className="status-pill amber">Paystack sandbox</span>} />;
  if (!features.paystack) return <main className="app-main">{header}<p className="notice">Milestone collections are unavailable for this account in the current environment.</p></main>;

  const [attempts, lastRun] = await Promise.all([
    db.paymentAttempt.findMany({ orderBy: { createdAt: "desc" }, take: 100, include: { refunds: { orderBy: { createdAt: "asc" } }, funding: { select: { id: true, reference: true, status: true, holdReason: true, milestone: { select: { title: true } }, organisation: { select: { name: true } } } } } }),
    db.reconciliationRun.findFirst({ where: { scope: "PAYMENT_COLLECTION" }, orderBy: { startedAt: "desc" }, include: { items: { take: 50 } } }),
  ]);
  const succeeded = attempts.filter((a) => a.status === "SUCCEEDED");
  const collected = succeeded.reduce((sum, a) => sum + a.amountMinor, BigInt(0));
  const held = attempts.filter((a) => a.funding.holdReason).length;

  return <main className="app-main">{header}
    <div className="metric-grid">
      <article className="metric"><span>Attempts</span><strong>{attempts.length}</strong><small>Most recent 100</small></article>
      <article className="metric"><span>Collected</span><strong>{formatNaira(collected)}</strong><small>{succeeded.length} successful (test money)</small></article>
      <article className="metric"><span>On hold</span><strong>{held}</strong><small>Amount mismatch or reversal</small></article>
    </div>
    <form action={reconcileAction} className="inline-form finance-reconcile"><SubmitButton className="button button-secondary" pendingLabel="Reconciling payments…">Reconcile the last 7 days with Paystack</SubmitButton><span className="field-note">Compares Kintovo&apos;s payments and refunds with Paystack&apos;s lists and records every difference. It changes nothing.</span></form>
    {lastRun && <section className="panel"><div className="panel-header"><div><h2>Latest reconciliation</h2><span className="field-note">{lastRun.startedAt.toLocaleString("en-NG")} · {lastRun.checked} payments checked</span></div><span className={`status-pill ${lastRun.issueCount ? "amber" : "green"}`}>{lastRun.issueCount ? `${lastRun.issueCount} differences` : "No differences"}</span></div>
      {lastRun.items.length > 0 && <div className="panel-content"><ul className="review-history">{lastRun.items.map((item) => <li key={item.id}><div><strong>{item.kind.replaceAll("_", " ")}</strong><small>{item.detail}</small></div><span>{item.expected ? `expected ${item.expected}` : ""}{item.actual ? ` · actual ${item.actual}` : ""}</span></li>)}</ul></div>}
    </section>}
    <section className="review-list"><h2 className="section-subhead">Payment attempts</h2>
      {attempts.length ? attempts.map((attempt) => {
        const refunded = attempt.refunds.filter((r) => !["FAILED"].includes(r.status)).reduce((sum, r) => sum + r.amountMinor, BigInt(0));
        const refundable = attempt.status === "SUCCEEDED" && ["COLLECTED", "PAID_TO_PROFESSIONAL"].includes(attempt.funding.status) && refunded < attempt.amountMinor;
        return <article className="panel review-card" key={attempt.id}>
          <div className="panel-header"><div><h2>{formatNaira(attempt.amountMinor)} · {attempt.funding.milestone.title}</h2><span className="field-note">{attempt.funding.organisation.name} · {attempt.reference} · {attempt.createdAt.toLocaleString("en-NG")}</span></div><span className={`status-pill ${PILL[attempt.status] ?? "blue"}`}>{attempt.status.replaceAll("_", " ")}</span></div>
          <div className="panel-content">
            <p>Funding {attempt.funding.reference}: <strong>{attempt.funding.status.replaceAll("_", " ")}</strong>{attempt.funding.holdReason ? ` · on hold (${attempt.funding.holdReason.replaceAll("_", " ").toLowerCase()})` : ""}</p>
            <p className="field-note">Professional&apos;s share {formatNaira(attempt.recipientMinor)} to subaccount {attempt.subaccountCode ?? "none"} · platform share {formatNaira(attempt.platformShareMinor)}{attempt.providerFeesMinor !== null ? ` · Paystack fee ${formatNaira(attempt.providerFeesMinor)}` : ""}</p>
            {attempt.failureReason && <p className="field-note">{attempt.failureReason}</p>}
            {["CREATED", "INITIALIZED", "PENDING", "ABANDONED"].includes(attempt.status) && <form action={syncAttemptAction}><input type="hidden" name="attemptId" value={attempt.id} /><SubmitButton className="button button-secondary button-small" pendingLabel="Checking status…">Check with Paystack</SubmitButton></form>}
            {attempt.refunds.length > 0 && <ul className="review-history">{attempt.refunds.map((refund) => <li key={refund.id}><div><strong>Refund {formatNaira(refund.amountMinor)} · {refund.status.replaceAll("_", " ")}</strong><small>{refund.createdAt.toLocaleString("en-NG")} · {refund.reason ?? ""}{refund.failureReason ? ` · ${refund.failureReason}` : ""}</small></div>{!["PROCESSED", "FAILED"].includes(refund.status) && <form action={syncRefundAction}><input type="hidden" name="refundId" value={refund.id} /><SubmitButton className="button button-secondary button-small" pendingLabel="Checking refund…">Check refund</SubmitButton></form>}{refund.status === "NEEDS_ATTENTION" && !refund.providerRefundId && <div className="finance-actions">
              <form action={resolveRefundAction} className="inline-form"><input type="hidden" name="refundId" value={refund.id} /><input type="hidden" name="resolution" value="LINK" /><label>Paystack refund ID<input name="providerRefundId" inputMode="numeric" required maxLength={20} /></label><SubmitButton className="button button-secondary button-small" pendingLabel="Linking refund…">Link refund</SubmitButton></form>
              <form action={resolveRefundAction} className="inline-form"><input type="hidden" name="refundId" value={refund.id} /><input type="hidden" name="resolution" value="NOT_SENT" /><label>How you confirmed it wasn&apos;t sent<input name="note" required minLength={8} maxLength={300} /></label><SubmitButton className="button button-secondary button-small" pendingLabel="Saving outcome…">Mark as not sent</SubmitButton></form>
            </div>}</li>)}</ul>}
            {attempt.status === "DUPLICATE" && refunded < attempt.amountMinor && <form action={refundDuplicateAction} className="review-decision-form">
              <p className="form-alert">This is a second payment for a milestone that was already paid. Refund it to the business. The professional&apos;s subaccount was paid twice too; recover that share separately.</p>
              <input type="hidden" name="attemptId" value={attempt.id} />
              <input type="hidden" name="idempotencyKey" value={randomUUID()} />
              <label>Reason<input name="reason" required minLength={8} maxLength={300} defaultValue="Duplicate payment for an already paid milestone." /></label>
              <SubmitButton className="button button-primary button-small" pendingLabel="Requesting refund…" confirmMessage="Request a full refund for this duplicate payment?">Refund duplicate payment</SubmitButton>
            </form>}
            {attempt.status === "SUCCEEDED" && attempt.funding.status === "COLLECTED" && !attempt.funding.holdReason && <form action={confirmSettlementAction} className="inline-form">
              <input type="hidden" name="fundingId" value={attempt.fundingId} />
              <label>Paystack settlement reference for the professional&apos;s share<input name="settlementReference" required minLength={3} maxLength={100} autoComplete="off" /></label>
              <SubmitButton className="button button-secondary button-small" pendingLabel="Saving confirmation…" confirmMessage="Confirm that the professional’s share was paid out?">Confirm paid out</SubmitButton>
            </form>}
            {refundable && <form action={refundAction} className="review-decision-form">
              <input type="hidden" name="fundingId" value={attempt.fundingId} />
              <input type="hidden" name="idempotencyKey" value={randomUUID()} />
              <label>Refund amount in naira (leave empty to refund the remaining {formatNaira(attempt.amountMinor - refunded)})<input name="amount" inputMode="decimal" pattern="\d+(\.\d{1,2})?" autoComplete="off" /></label>
              <label>Reason<input name="reason" required minLength={8} maxLength={300} /></label>
              <SubmitButton className="button button-secondary button-small" pendingLabel="Requesting refund…" confirmMessage="Send this refund request to Paystack?">Refund through Paystack</SubmitButton>
            </form>}
          </div>
        </article>;
      }) : <p className="field-note">No milestone payments yet.</p>}
    </section>
    <p className="legal-note">Sandbox only: Paystack test mode moves no real money. Refunds can never exceed what was collected, and a repeated submission of the same form doesn&apos;t refund twice.</p>
  </main>;
}
