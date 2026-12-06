import Link from "next/link";
import { sandboxFeatures } from "@/server/finance/sandbox";

type Props = { user: { email: string | null; platformRole: string }; business: boolean; professional: boolean };

/**
 * Where to start sandbox testing (Paystack and Prembly test mode). Shown only to people who may
 * use the sandbox: everyone on Preview, and only the named testers in production.
 */
export function SandboxTestingPanel({ user, business, professional }: Props) {
  const features = sandboxFeatures(user);
  if (!features.any) return null;
  const staff = user.platformRole === "ADMIN" || user.platformRole === "FINANCE";
  const links = [
    ...((business || professional) && features.prembly ? [{ href: "/workspace/verification", label: business ? "Verify yourself, then your business" : "Verify your identity and add a payout account" }] : []),
    ...(business && features.paystack ? [{ href: "/workspace/payments", label: "Pay approved milestones" }] : []),
    ...(user.platformRole === "ADMIN" ? [{ href: "/workspace/operations/verification", label: "Verification review" }] : []),
    ...(staff && features.paystack ? [{ href: "/workspace/operations/payout-accounts", label: "Payout account review" }, { href: "/workspace/operations/collections", label: "Milestone collections" }] : []),
  ];
  return <section className="panel" style={{ marginBottom: 20 }} aria-label="Sandbox testing">
    <div className="panel-header"><div><h2>Sandbox testing</h2><span className="field-note">Test mode: use test cards and test ID numbers only. No real money moves.</span></div><span className="status-pill amber">Sandbox</span></div>
    <div className="panel-content">
      {links.length ? <ul className="review-history">{links.map((l) => <li key={l.href}><div><Link href={l.href}><strong>{l.label}</strong></Link></div></li>)}</ul> : <p className="field-note">This account has no testing steps. Use a business, professional or admin test account.</p>}
    </div>
  </section>;
}
