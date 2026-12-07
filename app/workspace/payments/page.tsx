import { SubmitButton } from "@/components/SubmitButton";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { PageHeader } from "@/components/PageHeader";
import { formatNaira, sandboxFeatures } from "@/server/finance/sandbox";
import { walletFeatures } from "@/server/wallet";
import { checkPaymentAction, payMilestoneAction } from "./actions";

const FUNDING_LABEL: Record<string, string> = { NOT_FUNDED: "Not yet approved", DUE: "Due: ready to pay", PAYMENT_INITIATED: "Payment started", PAYMENT_FAILED: "Payment didn't go through", COLLECTED: "Paid", PAID_TO_PROFESSIONAL: "Paid out", ON_HOLD_DISPUTE: "On hold: dispute open", REFUND_REQUESTED: "Refund in progress", REFUNDED: "Refunded", CHARGED_BACK: "Charged back", CANCELLED: "Cancelled" };

export default async function PaymentsPage() {
  const user = await requireUser();
  const memberships = await db.organisationMembership.findMany({ where: { userId: user.id }, select: { organisationId: true } });
  const projects = memberships.length ? await db.project.findMany({ where: { organisationId: { in: memberships.map((item) => item.organisationId) } }, select: { id: true } }) : [];
  const accessibleProjectIds = projects.map((project) => project.id);
  const features = sandboxFeatures(user);
  const pagaWallet = await walletFeatures(user);
  const canPay = memberships.length ? await db.organisationMembership.findMany({ where: { userId: user.id, OR: [{ role: { in: ["OWNER", "ADMIN"] } }, { canApproveSpend: true }] }, select: { organisationId: true } }) : [];
  const payableOrgs = new Set(canPay.map((m) => m.organisationId));
  const fundings = features.paystack && memberships.length ? await db.milestoneFunding.findMany({
    where: { model: "PAY_AFTER_APPROVAL", organisationId: { in: memberships.map((m) => m.organisationId) } },
    include: { milestone: { select: { title: true, project: { select: { title: true } } } }, paymentAttempts: { orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: { statusChangedAt: "desc" }, take: 100,
  }) : [];
  const obligations = await db.compensationObligation.findMany({ where: { OR: [{ recipientId: user.id }, { createdById: user.id }, ...(accessibleProjectIds.length ? [{ projectId: { in: accessibleProjectIds } }] : [])] }, include: { ledgerEntries: { orderBy: { createdAt: "asc" } } }, orderBy: { createdAt: "desc" }, take: 200 });
  return <main className="app-main"><PageHeader eyebrow="Financial records" title="Payments" description="View payment obligations and ledger entries linked to approved work." action={<span className="status-pill amber">{features.paystack ? "Paystack sandbox · test only" : pagaWallet ? "Paga Sandbox only" : "Not live yet"}</span>} />
    {features.paystack && <section className="review-list"><h2 className="section-subhead">Milestone payments <span className="status-pill amber">Paystack sandbox · test cards only</span></h2>
      {fundings.length ? fundings.map((item) => {
        const attempt = item.paymentAttempts[0];
        const payable = payableOrgs.has(item.organisationId) && !item.holdReason && (item.status === "DUE" || item.status === "PAYMENT_FAILED");
        const continueUrl = item.status === "PAYMENT_INITIATED" && attempt?.authorizationUrl && ["INITIALIZED", "PENDING"].includes(attempt.status) ? attempt.authorizationUrl : null;
        return <article className="panel" key={item.id}>
          <div className="panel-header"><div><h2>{item.milestone.title}</h2><span className="field-note">{item.milestone.project.title} · {item.reference}</span></div><span className={`status-pill ${["COLLECTED", "PAID_TO_PROFESSIONAL"].includes(item.status) ? "green" : item.status === "DUE" ? "blue" : "amber"}`}>{FUNDING_LABEL[item.status] ?? item.status}</span></div>
          <div className="panel-content">
            <ul className="review-history">
              <li><div><strong>Milestone (paid to the professional in full)</strong></div><span>{formatNaira(item.milestoneAmountMinor)}</span></li>
              <li><div><strong>Kintovo fee</strong><small>{item.platformFeeBps !== null ? `${(item.platformFeeBps / 100).toFixed(2)}% agreed when the agreement was accepted` : ""}</small></div><span>{formatNaira(item.platformFeeMinor)}</span></li>
              {item.vatMinor > BigInt(0) && <li><div><strong>VAT on the fee</strong></div><span>{formatNaira(item.vatMinor)}</span></li>}
              {item.businessChargesMinor > BigInt(0) && <li><div><strong>Payment charges</strong></div><span>{formatNaira(item.businessChargesMinor)}</span></li>}
              <li><div><strong>Total</strong></div><span><strong>{formatNaira(item.totalDueMinor)}</strong></span></li>
            </ul>
            {item.holdReason && <p className="form-alert">This payment is on hold for review by our finance team.</p>}
            {attempt?.status === "FAILED" && attempt.failureReason && <p className="field-note">Last attempt: {attempt.failureReason}</p>}
            <div className="finance-actions">
              {payable && <form action={payMilestoneAction}><input type="hidden" name="fundingId" value={item.id} /><SubmitButton className="button button-primary" pendingLabel="Opening checkout…">{item.status === "PAYMENT_FAILED" ? "Try paying again" : `Pay ${formatNaira(item.totalDueMinor)}`}</SubmitButton></form>}
              {continueUrl && payableOrgs.has(item.organisationId) && <a className="button button-primary" href={continueUrl} rel="noopener noreferrer">Continue to payment</a>}
              {attempt && ["CREATED", "INITIALIZED", "PENDING", "ABANDONED"].includes(attempt.status) && payableOrgs.has(item.organisationId) && <form action={checkPaymentAction}><input type="hidden" name="attemptId" value={attempt.id} /><SubmitButton className="button button-secondary button-small" pendingLabel="Checking status…">Check payment status</SubmitButton></form>}
            </div>
          </div>
        </article>;
      }) : <p className="field-note">No milestones are due for payment.</p>}
      <p className="field-note">Payment is collected after you approve a milestone. The professional receives the full milestone amount; Kintovo&apos;s fee and any charges are added on top. This is not escrow.</p>
    </section>}
    {obligations.length ? <div className="review-list"><h2 className="section-subhead">Earlier payment records</h2>{obligations.map((item) => {
      const providerLabel = item.simulated ? "Simulated record" : item.status === "PROVIDER_CONFIRMED_PAID" ? "Provider-confirmed settlement" : "Awaiting provider confirmation";
      return <article className="panel" key={item.id}><div className="panel-header"><div><h2>{item.reference}</h2><span className="field-note">{pagaWallet ? `${item.provider} · ` : ""}{providerLabel}</span></div><span className={`status-pill ${item.status === "SIMULATED_PAID" || item.status === "PROVIDER_CONFIRMED_PAID" ? "green" : "amber"}`}>{item.status.replaceAll("_", " ")}</span></div><div className="panel-content"><p><strong>{item.currency} {item.amount.toLocaleString("en-NG")}</strong> · Created {item.createdAt.toLocaleDateString("en-NG")}{item.paidAt ? ` · Recorded paid ${item.paidAt.toLocaleDateString("en-NG")}` : ""}</p>{item.failureReason && <p className="field-note">Record note: {item.failureReason}</p>}<ul className="review-history">{item.ledgerEntries.map((entry) => <li key={entry.id}><div><strong>{entry.kind.replaceAll("_", " ")}</strong><small>{entry.createdAt.toLocaleString("en-NG")} · {entry.providerEventId ?? "No provider event ID"}</small></div><span>{entry.currency} {entry.amount.toLocaleString("en-NG")}</span></li>)}</ul></div></article>;
    })}</div> : features.paystack ? null : <section className="panel empty-state"><div><span className="empty-icon">◉</span><h3>No payment obligations</h3><p>Approved milestones create payment records for operations to reconcile. This obligation ledger is not a safeguarded escrow account.</p></div></section>}
    <p className="legal-note">{pagaWallet ? "Paga Sandbox uses test funds and does not move real money." : "Payments are in testing and use test funds only; no real money moves."} Live processing is disabled. The payment obligation ledger records application activity; it does not provide escrow or conditional custody.</p></main>;
}
