import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { saveRateCeiling, setPaymentModel, updatePlatformSetting } from "../actions";
import { isProductionDeployment, productionSandboxEnabled } from "@/server/finance/escrow-provider";
import { sandboxTesterEmails } from "@/server/finance/sandbox";

const flags = [
  { key: "NEW_PROJECTS_ENABLED", label: "New project briefs", description: "Allow authorised business users to create project briefs." },
  { key: "CAMPAIGNS_ENABLED", label: "Creator campaigns", description: "Allow campaign creation and invitations." },
  { key: "MANUAL_ATTRIBUTION_ENABLED", label: "Manual test attribution", description: "Allow creators to enter conversion claims for human review." },
] as const;

export default async function PlatformSettingsPage() {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN") redirect("/workspace");
  const [settings, ceilings, paymentRow] = await Promise.all([
    db.platformSetting.findMany({ where: { key: { in: flags.map((item) => item.key) } } }),
    db.rateCeiling.findMany({ orderBy: [{ currency: "asc" }, { level: "asc" }] }),
    db.platformSetting.findUnique({ where: { key: "payment_model" } }),
  ]);
  const currentModel = String((paymentRow?.value as Record<string, unknown> | null)?.model ?? "OFF");
  const production = isProductionDeployment();
  const canChangeModel = !production || productionSandboxEnabled();
  const env = process.env;
  const ready = [
    { label: "Paga (wallets)", ok: env.PAGA_ENABLE_SANDBOX === "true" && Boolean(env.PAGA_SANDBOX_SECRET_KEY) && Boolean(env.PAGA_BANK_ENCRYPTION_KEY) },
    { label: "Paystack (direct payment)", ok: env.PAYSTACK_SANDBOX_ENABLED === "true" && Boolean(env.PAYSTACK_SECRET_KEY) },
    { label: "Prembly (verification)", ok: env.PREMBLY_SANDBOX_ENABLED === "true" && Boolean(env.PREMBLY_SECRET_KEY) },
    ...(production ? [{ label: `Testers-only sandbox (${sandboxTesterEmails().size} tester${sandboxTesterEmails().size === 1 ? "" : "s"})`, ok: productionSandboxEnabled() && sandboxTesterEmails().size > 0 }] : []),
  ];
  const levels = ["LEVEL_1", "LEVEL_2", "LEVEL_3", "LEVEL_4"] as const;
  const currencies = ["NGN", "USD", "GBP", "EUR"] as const;
  return <main className="app-main"><PageHeader eyebrow="Operations · Administration" title="Platform settings" description="Operational feature switches. Secrets, payment credentials, and private storage configuration remain environment-managed." />
    <div className="review-list">{flags.map((flag) => { const setting = settings.find((item) => item.key === flag.key); const enabled = typeof setting?.value === "boolean" ? setting.value : true; return <article className="panel" key={flag.key}><div className="panel-content"><div className="offer-heading"><div><h2>{flag.label}</h2><p className="field-note">{flag.description}</p></div><span className={`status-pill ${enabled ? "green" : "amber"}`}>{enabled ? "Enabled" : "Paused"}</span></div><form action={updatePlatformSetting} className="inline-form"><input type="hidden" name="key" value={flag.key} /><button className="button button-secondary button-small" name="enabled" value={String(!enabled)}>{enabled ? "Pause feature" : "Enable feature"}</button></form></div></article>; })}</div>
    <section className="panel" style={{ marginBottom: 16 }}><div className="panel-header"><div><h2>Payment method</h2><span className="field-note">How approved milestones are paid. Only one method is active at a time, so nothing is paid twice.{production ? " In production this applies only to payments between named test accounts." : ""}</span></div><span className="status-pill amber">Sandbox</span></div><div className="panel-content">
      <ul className="review-history">{ready.map((item) => <li key={item.label}><div><strong>{item.label}</strong><small>{item.ok ? "Configured in this deployment" : "Not configured: add its settings in Vercel and redeploy"}</small></div><span className={`status-pill ${item.ok ? "green" : "amber"}`}>{item.ok ? "Ready" : "Not set up"}</span></li>)}</ul>
      {canChangeModel ? <form action={setPaymentModel} className="review-decision-form"><label>Payment method<select name="model" defaultValue={currentModel}>
        <option value="WALLET">Wallet (Paga): businesses fund a wallet; approved work is paid wallet to wallet</option>
        <option value="PAY_AFTER_APPROVAL">Direct payment (Paystack): the business pays each approved milestone by card or transfer</option>
        <option value="OFF">Off: no payments</option>
      </select></label><button className="button button-primary">Save payment method</button></form> : <p className="form-alert">The payment method can only be changed while the testers-only sandbox is on (KINTOVO_PRODUCTION_SANDBOX=true).</p>}
    </div></section>
    <section className="panel rate-ceiling-panel"><div className="panel-header"><div><h2>Specialist rate ceilings</h2><span className="field-note">Set the maximum fee a Specialist may propose at each level and currency. A missing ceiling blocks new and counter proposals in that combination.</span></div></div><div className="panel-content"><div className="rate-ceiling-list">{currencies.flatMap((currency) => levels.map((level) => {
      const ceiling = ceilings.find((item) => item.currency === currency && item.level === level);
      return <form action={saveRateCeiling} className="rate-ceiling-row" key={`${currency}-${level}`}><input type="hidden" name="currency" value={currency} /><input type="hidden" name="level" value={level} /><strong>{currency} · {level.replaceAll("_", " ")}</strong><label>Maximum fee<input name="amount" type="number" min="1" max="2147483647" step="1" required defaultValue={ceiling?.amount ?? ""} placeholder="Configure ceiling" /></label><button className="button button-secondary button-small">Save ceiling</button></form>;
    }))}</div></div></section>
    <p className="legal-note">Changes are audit-logged. Turning off a feature does not delete existing records. Campaign and payment settings do not enable live provider integrations.</p>
  </main>;
}
