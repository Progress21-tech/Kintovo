import Link from "next/link";
import type { WalletActivity } from "@/server/wallet";

/** "₦1,234.56" from kobo, without floating point. */
export function naira(minor: bigint | null | undefined) {
  if (minor === null || minor === undefined) return "—";
  const negative = minor < BigInt(0);
  const abs = negative ? -minor : minor;
  return `${negative ? "−" : ""}₦${(abs / BigInt(100)).toLocaleString("en-NG")}.${(abs % BigInt(100)).toString().padStart(2, "0")}`;
}

export function StatCard({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: "primary" | "warn" }) {
  return <article className={`metric wallet-stat${tone ? ` wallet-stat-${tone}` : ""}`}><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</article>;
}

/** The steps still needed before the wallet works, Upwork/Payoneer style. */
export function SetupChecklist({ steps }: { steps: { done: boolean; title: string; body: React.ReactNode }[] }) {
  if (steps.every((s) => s.done)) return null;
  const next = steps.findIndex((s) => !s.done);
  return <section className="panel wallet-setup" aria-label="Wallet set-up">
    <div className="panel-header"><div><h2>Set up your wallet</h2><span className="field-note">{steps.filter((s) => s.done).length} of {steps.length} done</span></div></div>
    <ol className="wallet-steps">{steps.map((s, i) => <li key={s.title} className={s.done ? "done" : i === next ? "current" : ""}>
      <span className="wallet-step-mark" aria-hidden="true">{s.done ? "✓" : i + 1}</span>
      <div><strong>{s.title}</strong>{!s.done && i === next && <div className="wallet-step-body">{s.body}</div>}</div>
    </li>)}</ol>
  </section>;
}

const STATUS: Record<WalletActivity["status"], { label: string; pill: string }> = {
  COMPLETED: { label: "Completed", pill: "green" },
  PENDING: { label: "Processing", pill: "blue" },
  IN_REVIEW: { label: "In review", pill: "amber" },
  FAILED: { label: "Failed", pill: "amber" },
};

export function ActivityList({ items, empty }: { items: WalletActivity[]; empty: React.ReactNode }) {
  return <section className="panel" aria-label="Wallet activity">
    <div className="panel-header"><div><h2>Activity</h2><span className="field-note">Deposits, payments and withdrawals, newest first</span></div></div>
    <div className="panel-content">{items.length === 0 ? <p className="field-note">{empty}</p> : <div className="table-scroll"><table className="data-table wallet-activity">
      <thead><tr><th scope="col">Date</th><th scope="col">Description</th><th scope="col">Status</th><th scope="col" className="wallet-amount-col">Amount</th></tr></thead>
      <tbody>{items.map((a) => <tr key={a.id}>
        <td>{a.at.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</td>
        <th scope="row"><span>{a.label}</span><small>{a.detail}</small></th>
        <td><span className={`status-pill ${STATUS[a.status].pill}`}>{STATUS[a.status].label}</span></td>
        <td className={`wallet-amount-col ${a.direction === "IN" ? "wallet-in" : "wallet-out"}`}>{a.direction === "IN" ? "+" : "−"}{naira(a.amountMinor)}</td>
      </tr>)}</tbody>
    </table></div>}</div>
  </section>;
}

export function VerifyLink({ business }: { business?: boolean }) {
  return <p className="field-note">{business ? "Verify yourself, then your business (CAC), on " : "Verify your identity (BVN or NIN and a selfie) on "}<Link className="text-link" href="/workspace/verification">Financial verification</Link>.</p>;
}
