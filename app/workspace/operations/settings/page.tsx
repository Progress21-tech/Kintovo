import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { CeilingForm, FeatureForm } from "./SettingForms";

const flags = [
  { key: "NEW_PROJECTS_ENABLED", label: "New project briefs", description: "Allow authorised business users to create project briefs." },
  { key: "CAMPAIGNS_ENABLED", label: "Creator campaigns", description: "Allow campaign creation and invitations." },
  { key: "MANUAL_ATTRIBUTION_ENABLED", label: "Manual test attribution", description: "Allow creators to enter conversion claims for human review." },
] as const;

export default async function PlatformSettingsPage() {
  const user = await requireUser();
  if (user.platformRole !== "ADMIN") redirect("/workspace");
  const [settings, ceilings] = await Promise.all([
    db.platformSetting.findMany({ where: { key: { in: flags.map((item) => item.key) } } }),
    db.rateCeiling.findMany({ orderBy: [{ currency: "asc" }, { level: "asc" }] }),
  ]);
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
    <p className="legal-note">Changes are audit-logged. Turning off a feature does not delete existing records. Campaign and payment settings do not enable live provider integrations.</p>
  </main>;
}
