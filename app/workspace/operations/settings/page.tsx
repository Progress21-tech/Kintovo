import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { setPaymentModel } from "../actions";
import { isProductionDeployment, productionSandboxEnabled } from "@/server/finance/escrow-provider";
import { sandboxTesterEmails } from "@/server/finance/sandbox";
import { CeilingForm, FeatureForm } from "./SettingForms";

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
  return <main className="app-main">
    <PageHeader eyebrow="Operations · Administration" title="Platform settings" description="Manage proposal limits and the features available across Kintovo." />
    <section className="panel rate-ceiling-panel" aria-labelledby="ceiling-title">
      <div className="panel-header"><div><h2 id="ceiling-title">Specialist Rate Ceilings</h2>
        <p className="field-note">Each ceiling is the maximum fee a Specialist can propose at that level in that currency. An unconfigured level blocks new proposals and counteroffers.</p>
        <nav className="currency-links" aria-label="Jump to currency">{currencies.map((currency) =>
          <a key={currency} href={`#ceilings-${currency}`}>{currency}</a>)}</nav>
      </div></div>
      <div className="panel-content">{currencies.map((currency) => <section key={currency} id={`ceilings-${currency}`} className="ceiling-group" aria-label={currency}>
        <h3>{currency} <span>{{ NGN: "Nigerian naira", USD: "US dollar", GBP: "British pound", EUR: "Euro" }[currency]}</span></h3>
        <div className="ceiling-grid">{levels.map((level) => {
          const ceiling = ceilings.find((item) => item.currency === currency && item.level === level);
          return <CeilingForm key={level} currency={currency} level={level} amount={ceiling?.amount ?? null} />;
        })}</div>
      </section>)}</div>
    </section>
    <section className="panel"><div className="panel-header"><h2>Feature controls</h2></div>
      <div className="panel-content">{flags.map((flag) => {
        const value = settings.find((item) => item.key === flag.key)?.value;
        const enabled = typeof value === "boolean" ? value : true;
        return <article className="feature-row" key={flag.key}>
          <div><h3>{flag.label}</h3><p className="field-note">{flag.description}</p></div>
          <span className={`status-pill ${enabled ? "green" : "amber"}`}>{enabled ? "Enabled" : "Paused"}</span>
          <FeatureForm settingKey={flag.key} enabled={enabled} />
        </article>;
      })}</div>
    </section>
    <section className="panel"><div className="panel-header"><div><h2>Payment method</h2><span className="field-note">How approved milestones are paid. Only one method is active at a time, so nothing is paid twice.{production ? " In production this applies only to payments between named test accounts." : ""}</span></div><span className="status-pill amber">Sandbox</span></div><div className="panel-content">
      <ul className="review-history">{ready.map((item) => <li key={item.label}><div><strong>{item.label}</strong><small>{item.ok ? "Configured in this deployment" : "Not configured: add its settings in Vercel and redeploy"}</small></div><span className={`status-pill ${item.ok ? "green" : "amber"}`}>{item.ok ? "Ready" : "Not set up"}</span></li>)}</ul>
      {canChangeModel ? <form action={setPaymentModel} className="review-decision-form"><label>Payment method<select name="model" defaultValue={currentModel}>
        <option value="WALLET">Wallet (Paga): businesses fund a wallet; approved work is paid wallet to wallet</option>
        <option value="PAY_AFTER_APPROVAL">Direct payment (Paystack): the business pays each approved milestone by card or transfer</option>
        <option value="OFF">Off: no payments</option>
      </select></label><button className="button button-primary">Save payment method</button></form> : <p className="form-alert">The payment method can only be changed while the testers-only sandbox is on (KINTOVO_PRODUCTION_SANDBOX=true).</p>}
    </div></section>
    <p className="legal-note">Changes are audit-logged. Turning off a feature does not delete existing records. Campaign and payment settings do not enable live provider integrations.</p>
  </main>;
}
