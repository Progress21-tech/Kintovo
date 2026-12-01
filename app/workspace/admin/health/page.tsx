import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { collectSystemHealth, worstStatus, type HealthStatus } from "@/server/system-health";

export const dynamic = "force-dynamic";

const pill: Record<HealthStatus, { className: string; label: string }> = {
  ok: { className: "status-pill green", label: "OK" },
  warn: { className: "status-pill amber", label: "Check" },
  fail: { className: "status-pill coral", label: "Action needed" },
};

export default async function SystemHealthPage() {
  const user = await requireUser();
  if (!["ADMIN", "OPERATIONS", "FINANCE"].includes(user.platformRole)) redirect("/workspace");
  const [checks, lastAlert] = await Promise.all([
    collectSystemHealth(),
    db.auditLog.findFirst({ where: { action: "SYSTEM_HEALTH_ALERT", entityType: "System" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
  ]);
  const overall = worstStatus(checks);
  const areas = [...new Set(checks.map((item) => item.area))];
  return <main className="app-main">
    <PageHeader eyebrow="Staff" title="System health" description="Stuck payments, failed provisioning, delivery backlogs and missing configuration, read from Kintovo's own records. Admins are emailed when a check changes to “Check” or “Action needed”." action={<span className={pill[overall].className}>{overall === "ok" ? "All checks pass" : pill[overall].label}</span>} />
    {areas.map((area) => <section className="panel" style={{ marginBottom: 16 }} key={area}>
      <div className="panel-header"><h2>{area}</h2></div>
      <div className="panel-content"><div className="table-scroll"><table className="data-table">
        <thead><tr><th scope="col">Check</th><th scope="col">Status</th><th scope="col">Detail</th></tr></thead>
        <tbody>{checks.filter((item) => item.area === area).map((item) => <tr key={item.key}>
          <th scope="row">{item.label}</th>
          <td><span className={pill[item.status].className}>{pill[item.status].label}</span></td>
          <td>{item.summary}{item.href && item.status !== "ok" && <> <Link href={item.href}>Open</Link></>}</td>
        </tr>)}</tbody>
      </table></div></div>
    </section>)}
    <p className="field-note">Last alert email: {lastAlert ? lastAlert.createdAt.toLocaleString("en-NG") : "none sent yet"}. Alerts run with the scheduled job (/api/jobs/notifications). Site availability is watched separately by the external uptime check on /api/health.</p>
  </main>;
}
