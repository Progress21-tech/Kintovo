import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { sandboxFeatures } from "@/server/finance/sandbox";
import { syncPaymentAttempt } from "@/server/finance/collections";

/**
 * Paystack sends the business back here after checkout (?reference=...). The query string is
 * never trusted: the result shown is the one Paystack's verify API returns for an attempt that
 * belongs to one of this user's organisations. Re-loading the page is safe (sync is idempotent).
 */
export default async function PaymentReturnPage({ searchParams }: { searchParams: Promise<{ reference?: string; trxref?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const reference = (params.reference ?? params.trxref ?? "").slice(0, 200);
  const back = <Link className="button button-secondary" href="/workspace/payments">Back to payments</Link>;
  const page = (title: string, body: string, tone: "form-success" | "notice" | "form-alert") => <main className="app-main"><PageHeader eyebrow="Payments" title={title} action={<span className="status-pill amber">Paystack sandbox</span>} /><section className="panel"><div className="panel-content"><p className={tone}>{body}</p>{back}</div></section></main>;
  if (!sandboxFeatures(user).paystack) return page("Payments aren't available yet", "Milestone payments open when payments launch.", "notice");
  const attempt = reference ? await db.paymentAttempt.findUnique({ where: { reference }, include: { funding: { select: { organisationId: true } } } }) : null;
  const member = attempt ? await db.organisationMembership.findFirst({ where: { organisationId: attempt.funding.organisationId, userId: user.id }, select: { id: true } }) : null;
  if (!attempt || !member) return page("Payment not found", "We couldn't find this payment. Check the Payments page for its status.", "form-alert");
  let outcome: string;
  try {
    outcome = (await syncPaymentAttempt(attempt.id)).outcome;
  } catch {
    return page("Checking your payment", "We couldn't reach the payment provider just now. Your payment is safe; its status will update shortly on the Payments page.", "notice");
  }
  if (outcome === "SUCCEEDED") return page("Payment received", "Thank you. Your payment for this milestone was received. Paystack settles the professional's share to their bank account on its settlement schedule; Kintovo marks the milestone as paid out once that is confirmed.", "form-success");
  if (outcome === "PENDING") return page("Payment in progress", "Paystack hasn't confirmed the payment yet. This page and the Payments page update once it does.", "notice");
  if (outcome === "DUPLICATE") return page("Already paid", "This milestone had already been paid, so this second payment will be refunded to you. Our finance team has been alerted.", "notice");
  if (outcome === "MISMATCH") return page("Payment on hold", "The amount Paystack reported doesn't match this milestone. Our finance team will review it; you don't need to pay again.", "form-alert");
  return page("Payment didn't go through", "No money was taken for this attempt. You can try again from the Payments page.", "form-alert");
}
