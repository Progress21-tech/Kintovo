import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";
import { collectSystemHealth, worstStatus, type HealthStatus } from "@/server/system-health";
import { retryOutboxEvent } from "./actions";
import { topQueries } from "@/server/db-insights";

export const dynamic = "force-dynamic";

const pill: Record<HealthStatus, { className: string; label: string }> = {
  ok: { className: "status-pill green", label: "OK" },
  warn: { className: "status-pill amber", label: "Check" },
  fail: { className: "status-pill coral", label: "Action needed" },
};

export default async function SystemHealthPage() {
  const user = await requireUser();
  if (!["ADMIN", "OPERATIONS", "FINANCE"].includes(user.platformRole)) redirect("/workspace");
  const [checks, lastAlert, tasks] = await Promise.all([
    collectSystemHealth(),
    db.auditLog.findFirst({ where: { action: "SYSTEM_HEALTH_ALERT", entityType: "System" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    db.outboxEvent.findMany({ where: { OR: [{ status: "DEAD" }, { status: { in: ["PENDING", "PROCESSING"] }, attempts: { gt: 0 } }] }, orderBy: { updatedAt: "desc" }, take: 25, select: { id: true, type: true, idempotencyKey: true, status: true, attempts: true, runAfter: true, lastError: true } }),
  ]);
  const canRetry = user.platformRole === "ADMIN" || user.platformRole === "FINANCE";
  const queries = user.platformRole === "ADMIN" ? await topQueries() : null;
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
    <section className="panel" style={{ marginBottom: 16 }} id="outbox">
      <div className="panel-header"><div><h2>Background tasks needing attention</h2><span className="field-note">Background tasks (payment checks, refunds, automation events) are retried automatically (1 min, 5 min, 30 min, 2 h, 12 h). Tasks that fail every retry stop here.</span></div></div>
      <div className="panel-content">{tasks.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th scope="col">Task</th><th scope="col">Status</th><th scope="col">Attempts</th><th scope="col">Last error</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
        <tbody>{tasks.map((task) => <tr key={task.id}>
          <th scope="row"><code>{task.type}</code><br /><small className="field-note">{task.idempotencyKey}</small></th>
          <td><span className={task.status === "DEAD" ? pill.fail.className : pill.warn.className}>{task.status === "DEAD" ? "Gave up" : `Retrying ${task.runAfter.toLocaleString("en-NG")}`}</span></td>
          <td>{task.attempts}</td>
          <td>{task.lastError ?? "—"}</td>
          <td>{task.status === "DEAD" && canRetry && <form action={retryOutboxEvent}><input type="hidden" name="eventId" value={task.id} /><button className="button button-secondary button-small">Retry</button></form>}</td>
        </tr>)}</tbody>
      </table></div> : <p className="field-note">No background task is failing or waiting for a retry.</p>}</div>
    </section>
    {queries && <section className="panel" style={{ marginBottom: 16 }} id="database">
      <div className="panel-header"><div><h2>Database: most expensive queries</h2><span className="field-note">Measured by Postgres since statistics were last reset. Use this before adding indexes or a bigger database.</span></div></div>
      <div className="panel-content">{queries.enabled ? (queries.rows.length ? <div className="table-scroll"><table className="data-table">
        <thead><tr><th scope="col">Query (values hidden)</th><th scope="col">Calls</th><th scope="col">Total ms</th><th scope="col">Mean ms</th></tr></thead>
        <tbody>{queries.rows.map((row, index) => <tr key={index}><td><code style={{ whiteSpace: "normal", wordBreak: "break-word" }}>{row.query}</code></td><td>{row.calls.toLocaleString("en-NG")}</td><td>{row.totalMs.toLocaleString("en-NG")}</td><td>{row.meanMs}</td></tr>)}</tbody>
      </table></div> : <p className="field-note">No statistics recorded yet.</p>) : <p className="field-note">{queries.reason} To turn it on, run <code>CREATE EXTENSION IF NOT EXISTS pg_stat_statements;</code> once in the Neon SQL editor (docs/operations-runbook.md).</p>}</div>
    </section>}
    <p className="field-note">Last alert email: {lastAlert ? lastAlert.createdAt.toLocaleString("en-NG") : "none sent yet"}. Alerts run with the scheduled job (/api/jobs/notifications). Site availability is watched separately by the external uptime check on /api/health.</p>
  </main>;
}
