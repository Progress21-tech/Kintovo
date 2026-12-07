import { SubmitButton } from "@/components/SubmitButton";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { payoutAccountsAwaitingReview } from "@/server/finance/payout-accounts";
import { paystackSandbox } from "@/server/finance/paystack";
import { sandboxFeatures } from "@/server/finance/sandbox";
import { decidePayoutAccountAction } from "./actions";

/**
 * Audit M16: payout accounts whose bank name didn't match the person's verified ID. The bank's
 * name is never stored for a mismatch (audit H6), so the reviewer decides on evidence the person
 * provides outside Kintovo and records it in the reason.
 */
export default async function PayoutAccountReviewPage() {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN" && user.platformRole !== "FINANCE") redirect("/workspace");
  const features = sandboxFeatures(user);
  if (!features.paystack) return <main className="app-main"><PageHeader eyebrow="Finance" title="Payout account review" description="Payout accounts aren't available in this environment." /></main>;
  const queue = await payoutAccountsAwaitingReview(100);
  let banks: { name: string; code: string }[] = [];
  try { banks = await paystackSandbox().listBanks(); } catch { banks = []; }
  const bankName = (code: string) => banks.find((b) => b.code === code)?.name ?? `Bank ${code}`;

  return <main className="app-main">
    <PageHeader eyebrow="Finance" title="Payout account review" description="Bank accounts whose name didn't match the person's verified ID. Your decision and reason are recorded in the audit log." action={<span className="status-pill amber">{queue.length} waiting</span>} />
    <section className="review-list">{queue.length ? queue.map((a) => <article className="panel review-card" key={a.id}>
      <div className="panel-header"><div><h2>{a.user.name} · {a.user.email}</h2><span className="field-note">{bankName(a.bankCode)} ···· {a.accountLast4} · {a.environment === "SANDBOX" ? "sandbox test data" : a.environment} · added {a.createdAt.toLocaleString("en-NG")}</span></div><span className="status-pill amber">Name check: in review</span></div>
      <div className="panel-content">
        <p className="notice">The bank&apos;s account name didn&apos;t match the name on this person&apos;s verified ID. Kintovo doesn&apos;t keep the bank&apos;s name for a mismatch, so ask the person for evidence that the account is theirs (for example a recent bank statement) before approving.</p>
        {!a.subaccountCode && <p className="field-note">No payment subaccount was created. If approved, the account stays &quot;waiting for payment set-up&quot; and the person needs to add it again.</p>}
        {a.userId === user.id ? <p className="field-note">This is your own account. Another reviewer must decide it.</p> : <form action={decidePayoutAccountAction} className="review-decision-form">
          <input type="hidden" name="accountId" value={a.id} />
          <label>Decision<select name="decision" required defaultValue="">
            <option disabled value="">Choose a decision</option>
            <option value="APPROVE">Approve: the account belongs to this person</option>
            <option value="REJECT">Reject: don&apos;t use this account</option>
          </select></label>
          <label>Reason<textarea name="note" required minLength={5} maxLength={500} placeholder="What evidence you checked and why you decided this" /></label>
          <SubmitButton className="button button-primary" pendingLabel="Recording decision…">Record decision</SubmitButton>
        </form>}
      </div>
    </article>) : <p className="field-note">Nothing is waiting for review.</p>}</section>
    <p className="legal-note">Payments only ever go to an approved, active payout account. A rejected account is never used.</p>
  </main>;
}
