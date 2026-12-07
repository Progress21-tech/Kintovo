import { db } from "@/server/db";
import { getSchemaStatus } from "@/server/schema-status";
import { objectStorage, objectStorageForUploads } from "@/server/object-storage";
import { projectLedger, reconcileLedger } from "@/server/ledger-projector";
import { jobFreshness, type JobFreshness } from "@/server/ops";

/**
 * Operational health checks built from Kintovo's own tables. They answer "is anything stuck
 * or failing that a person must act on?" for staff (/workspace/admin/health) and for the
 * scheduled alert digest (/api/jobs/notifications). Every query uses an existing index and
 * reads counts or a handful of rows, so the checks are cheap to run on each page view.
 *
 * This complements, and does not replace, error monitoring (Sentry) and an external uptime
 * check on /api/health: those catch crashes and outages, these catch stuck money and work.
 */

export type HealthStatus = "ok" | "warn" | "fail";
export type HealthCheck = { key: string; area: string; label: string; status: HealthStatus; summary: string; href?: string };

const HOUR = 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms);
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

function check(key: string, area: string, label: string, status: HealthStatus, summary: string, href?: string): HealthCheck {
  return { key, area, label, status, summary, href };
}

export async function collectSystemHealth(): Promise<HealthCheck[]> {
  const [
    schema,
    transfersStale, transfersVeryStale,
    payoutsInFlight, reversalsOwed, withdrawalsFailed,
    accountsFailed, accountsPendingLong,
    usdFailedRecently, usdTopUpPendingLong,
    webhooksUnprocessed,
    obligationsFailed, liveObligationsPendingLong,
    emailBacklog,
    storedObjectBytes,
  ] = await Promise.all([
    getSchemaStatus(),
    db.pagaCompensationTransfer.count({ where: { completedAt: null, createdAt: { lt: ago(HOUR) } } }),
    db.pagaCompensationTransfer.count({ where: { completedAt: null, createdAt: { lt: ago(24 * HOUR) } } }),
    db.pagaPayout.count({ where: { chargeCompletedAt: { not: null }, payoutCompletedAt: null, providerReversalId: null, createdAt: { lt: ago(HOUR) } } }),
    db.pagaPayout.count({ where: { providerReversalId: { not: null }, reimbursedAt: null } }),
    db.withdrawalRequest.count({ where: { status: "PAYOUT_FAILED" } }),
    db.pagaAccount.count({ where: { status: "FAILED" } }),
    db.pagaAccount.count({ where: { status: "PENDING", createdAt: { lt: ago(HOUR) } } }),
    db.pagaUsdCollection.count({ where: { status: { in: ["FUNDING_FAILED", "FAILED"] }, createdAt: { gte: ago(7 * 24 * HOUR) } } }),
    db.pagaUsdCollection.count({ where: { status: "TOP_UP_PENDING", createdAt: { lt: ago(HOUR) } } }),
    db.paymentWebhookEvent.count({ where: { processedAt: null, receivedAt: { lt: ago(15 * 60 * 1000) } } }),
    db.compensationObligation.count({ where: { status: "FAILED", simulated: false } }),
    db.compensationObligation.count({ where: { status: "PENDING", simulated: false, createdAt: { lt: ago(24 * HOUR) } } }),
    // Rows that were never attempted. A row is stamped when delivery is attempted (and
    // un-stamped if the send fails), so old unstamped rows mean delivery is not running.
    db.notification.count({ where: { emailedAt: null, createdAt: { lt: ago(2 * HOUR), gte: ago(3 * 24 * HOUR) } } }),
    db.$queryRaw<{ bytes: bigint | null }[]>`SELECT COALESCE(SUM("sizeBytes"), 0)::bigint AS bytes FROM "StoredObject"`.then((rows) => Number(rows[0]?.bytes ?? 0)).catch(() => 0),
  ]);

  // Background queue (ADR-004): DEAD events gave up after every retry; due events older than
  // a day mean the scheduled job runner is not running.
  const [outboxDead, outboxStalled] = await Promise.all([
    db.outboxEvent.count({ where: { status: "DEAD" } }),
    db.outboxEvent.count({ where: { status: "PENDING", runAfter: { lt: ago(26 * HOUR) } } }),
  ]);

  // Object storage (ADR-001). A HEAD request for a key that never exists checks the endpoint and
  // the credentials without writing anything: 404 means both work, 403 means the key is wrong.
  const wantsObjectStorage = process.env.PRIVATE_STORAGE_DRIVER?.trim().toLowerCase() === "s3";
  const store = objectStorage();
  const uploadStore = objectStorageForUploads();
  let storageProblem: string | null = null;
  if (wantsObjectStorage && !store) storageProblem = "PRIVATE_STORAGE_DRIVER=s3 is set but an OBJECT_STORAGE_* setting is missing, so new files still go to the database.";
  else if (store) {
    try { await store.head("health-check/never-exists"); }
    catch (error) { storageProblem = `Object storage did not answer correctly (${error instanceof Error ? error.message : "unknown error"}). Check OBJECT_STORAGE_ENDPOINT, the bucket and the access key.`; }
  }

  // Shadow ledger (ADR-007): compared with the authoritative payment records.
  // Bring the projection up to date first (idempotent and cheap once caught up), so a fresh
  // deploy does not report every open obligation as a difference before the daily job runs.
  const ledger = await projectLedger().then(() => reconcileLedger()).catch((error) => ({ issues: [{ kind: "UNBALANCED_ENTRY" as const, detail: `Reconciliation failed: ${error instanceof Error ? error.message : String(error)}` }], checkedPayables: 0, checkedWallets: 0 }));
  const unbalanced = ledger.issues.filter((issue) => issue.kind === "UNBALANCED_ENTRY").length;

  const jobs = await jobFreshness();
  const production = process.env.NODE_ENV === "production";
  const onVercel = Boolean(process.env.VERCEL);
  const smtp = Boolean(process.env.SMTP_HOST && process.env.EMAIL_FROM);
  const storedMb = Math.round(storedObjectBytes / (1024 * 1024));

  return [
    check("schema", "Platform", "Database schema",
      schema === "current" ? "ok" : schema === "unknown" ? "warn" : "fail",
      schema === "current" ? "All migrations in this build are applied."
        : schema === "behind" ? "Migrations are missing. Run the “Apply database migrations to Neon” workflow."
        : schema === "failed_migration" ? "A migration failed part-way. Resolve it before deploying again."
        : "The migration history could not be read."),
    check("errorMonitoring", "Platform", "Error monitoring",
      process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN ? "ok" : production ? "warn" : "ok",
      process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN ? "Sentry is configured." : "SENTRY_DSN is not set, so errors are only in the hosting logs and nobody is alerted."),
    cronCheck(onVercel, jobs),
    check("outbox", "Platform", "Background queue",
      outboxDead ? "fail" : outboxStalled ? "warn" : "ok",
      outboxDead || outboxStalled
        ? [outboxDead && `${plural(outboxDead, "task")} failed after every retry and needs a person`, outboxStalled && `${outboxStalled} waiting for more than a day (is the scheduled job running?)`].filter(Boolean).join("; ") + "."
        : "No failed or stalled background tasks.",
      "/workspace/admin/health#outbox"),
    check("email", "Notifications", "Email delivery",
      !smtp ? (production ? "warn" : "ok") : emailBacklog ? "warn" : "ok",
      !smtp ? "SMTP is not configured: account and notification emails are not sent."
        : emailBacklog ? `${plural(emailBacklog, "notification")} older than 2 hours have not been emailed. Check that the scheduled job is running.`
        : "No email backlog."),
    check("compensationTransfers", "Payments", "Compensation transfers",
      transfersVeryStale ? "fail" : transfersStale ? "warn" : "ok",
      transfersStale ? `${plural(transfersStale, "Paga transfer")} not confirmed after 1 hour${transfersVeryStale ? ` (${transfersVeryStale} after 24 hours)` : ""}. Reconcile in Finance operations.` : "No unconfirmed transfers.",
      "/workspace/operations/finance"),
    check("obligations", "Payments", "Compensation obligations",
      obligationsFailed ? "fail" : liveObligationsPendingLong ? "warn" : "ok",
      obligationsFailed || liveObligationsPendingLong
        ? [obligationsFailed && `${plural(obligationsFailed, "obligation")} failed`, liveObligationsPendingLong && `${liveObligationsPendingLong} pending for more than 24 hours`].filter(Boolean).join("; ") + "."
        : "No failed or overdue obligations.",
      "/workspace/operations/finance"),
    check("payouts", "Payments", "Withdrawals and payouts",
      reversalsOwed || withdrawalsFailed ? "fail" : payoutsInFlight ? "warn" : "ok",
      reversalsOwed || withdrawalsFailed || payoutsInFlight
        ? [reversalsOwed && `${plural(reversalsOwed, "reversed payout")} not yet reimbursed`, withdrawalsFailed && `${plural(withdrawalsFailed, "withdrawal")} with a failed payout`, payoutsInFlight && `${plural(payoutsInFlight, "payout")} charged but not confirmed after 1 hour`].filter(Boolean).join("; ") + "."
        : "No failed, reversed or stuck payouts.",
      "/workspace/operations/finance"),
    check("pagaAccounts", "Payments", "Paga account provisioning",
      accountsFailed ? "warn" : accountsPendingLong ? "warn" : "ok",
      accountsFailed || accountsPendingLong
        ? [accountsFailed && `${plural(accountsFailed, "account")} failed to provision`, accountsPendingLong && `${accountsPendingLong} still pending after 1 hour`].filter(Boolean).join("; ") + ". The background queue retries setup automatically; tasks that give up are listed below."
        : "No failed or pending accounts.",
      "/workspace/admin/webhooks"),
    check("ledger", "Payments", "Payment ledger (shadow)",
      unbalanced ? "fail" : ledger.issues.length ? "warn" : "ok",
      ledger.issues.length
        ? `${plural(ledger.issues.length, "difference")} between the shadow ledger and the payment records: ${ledger.issues.slice(0, 3).map((issue) => issue.detail).join(" ")}${ledger.issues.length > 3 ? " …" : ""}`
        : `Matches the payment records (${ledger.checkedPayables} payable balances, ${ledger.checkedWallets} wallets checked). Shadow mode: payments still use the existing records.`,
      "/workspace/operations/finance"),
    check("usdCollections", "Payments", "USD collections",
      usdFailedRecently || usdTopUpPendingLong ? "warn" : "ok",
      usdFailedRecently || usdTopUpPendingLong
        ? [usdFailedRecently && `${plural(usdFailedRecently, "collection")} failed in the last 7 days`, usdTopUpPendingLong && `${usdTopUpPendingLong} top-up pending after 1 hour`].filter(Boolean).join("; ") + "."
        : "No failed or stuck USD collections."),
    check("webhooks", "Payments", "Provider webhooks",
      webhooksUnprocessed ? "warn" : "ok",
      webhooksUnprocessed ? `${plural(webhooksUnprocessed, "webhook event")} unprocessed for more than 15 minutes.` : "All received events are processed.",
      "/workspace/admin/webhooks?state=unprocessed"),
    check("objectStorage", "Storage", "Object storage",
      storageProblem ? "fail" : "ok",
      storageProblem ?? (uploadStore ? `Connected to bucket "${uploadStore.bucket}". New uploads are stored there.` : store ? `Connected to bucket "${store.bucket}" for reading; new uploads go to the database (PRIVATE_STORAGE_DRIVER is not s3).` : "Not enabled: uploads are stored in the database (up to 4 MB each on Vercel).")),
    check("fileStorage", "Storage", "Files stored in the database",
      storedMb > 2048 || (store && storedMb > 0) ? "warn" : "ok",
      `${storedMb.toLocaleString("en-NG")} MB of uploaded files are stored in Postgres.${store && storedMb > 0 ? " Copy them to object storage with the “Copy files to object storage” workflow." : storedMb > 2048 ? " Plan the move to object storage (ADR-001)." : ""}`),
  ];
}

/**
 * Scheduled jobs: the secret must exist on Vercel, and each job must have completed a run
 * recently (recorded by runJob). Off Vercel (local development) nothing calls the jobs, so
 * missing runs are not a problem there.
 */
export function cronCheck(onVercel: boolean, jobs: JobFreshness[]): HealthCheck {
  const secret = Boolean(process.env.CRON_SECRET || process.env.JOB_SECRET);
  if (onVercel && !secret) return check("cron", "Platform", "Scheduled jobs", "fail", "CRON_SECRET is not set: Vercel Cron calls are rejected, so reminders, email retries, the background queue and these alerts do not run.");
  const when = (date: Date | null) => date ? date.toISOString().slice(0, 16).replace("T", " ") + " UTC" : "never";
  const problems = jobs.filter((item) => item.state !== "ok" || item.lastOutcome === "partial");
  if (!problems.length) return check("cron", "Platform", "Scheduled jobs", "ok", `Every job ran on time (${jobs.map((item) => `${item.job}: ${when(item.lastRunAt)}`).join("; ")}).`);
  const failing = onVercel && problems.some((item) => item.state === "failed" || item.state === "late");
  const detail = problems.map((item) => item.state === "never" ? `${item.label}: no completed run recorded yet (${item.schedule})`
    : item.state === "late" ? `${item.label}: last ran ${when(item.lastRunAt)}, expected ${item.schedule}`
    : item.state === "failed" ? `${item.label}: the last run at ${when(item.lastRunAt)} failed (see Sentry or the Vercel logs)`
    : `${item.label}: the last run at ${when(item.lastRunAt)} finished with a failed step (see Sentry)`).join("; ");
  return check("cron", "Platform", "Scheduled jobs", !onVercel ? "ok" : failing ? "fail" : "warn", onVercel ? `${detail}.` : `Not on Vercel, so scheduled jobs are not called here. ${detail}.`);
}

export function worstStatus(checks: HealthCheck[]): HealthStatus {
  return checks.some((item) => item.status === "fail") ? "fail" : checks.some((item) => item.status === "warn") ? "warn" : "ok";
}

/** A stable fingerprint of what is wrong, so an unchanged problem is not re-alerted every run. */
export function problemSignature(checks: HealthCheck[]) {
  return checks.filter((item) => item.status !== "ok").map((item) => `${item.key}:${item.status}`).sort().join(",");
}

/**
 * Sends the health digest to platform Admins when something needs attention: an in-app
 * notification plus a direct email (operational alerts bypass notification preferences).
 * An unchanged set of problems is alerted at most once every 20 hours; a new or worsened
 * problem is alerted on the next run. Returns what it did, for the job's response.
 */
export async function alertOnSystemHealth(send: (to: string, title: string, body: string, href: string) => Promise<void>) {
  const checks = await collectSystemHealth();
  const problems = checks.filter((item) => item.status !== "ok");
  if (!problems.length) return { problems: 0, alerted: 0 };
  const signature = problemSignature(checks);
  const previous = await db.auditLog.findFirst({ where: { action: "SYSTEM_HEALTH_ALERT", entityType: "System", entityId: "health", createdAt: { gte: ago(20 * HOUR) } }, orderBy: { createdAt: "desc" }, select: { metadata: true } });
  if ((previous?.metadata as { signature?: string } | null)?.signature === signature) return { problems: problems.length, alerted: 0, reason: "unchanged since the last alert" };
  const admins = await db.user.findMany({ where: { platformRole: "ADMIN", bannedAt: null, disabledAt: null }, select: { id: true, email: true } });
  const failing = problems.filter((item) => item.status === "fail").length;
  const title = failing ? `Kintovo needs attention: ${plural(failing, "failing check")}` : `Kintovo health: ${plural(problems.length, "warning")}`;
  const body = problems.map((item) => `${item.status === "fail" ? "ACTION NEEDED" : "Check"} · ${item.label}: ${item.summary}`).join("\n");
  const href = "/workspace/admin/health";
  // Stamped as emailed so the regular notification email job does not send it a second time.
  await db.notification.createMany({ data: admins.map((admin) => ({ userId: admin.id, category: "GENERAL", title, body, href, emailedAt: new Date() })) });
  let alerted = 0;
  for (const admin of admins) {
    try { await send(admin.email, title, body, href); alerted += 1; }
    catch (error) { console.error(JSON.stringify({ level: "error", event: "health_alert_email_failed", message: error instanceof Error ? error.message : "unknown" })); }
  }
  await db.auditLog.create({ data: { action: "SYSTEM_HEALTH_ALERT", entityType: "System", entityId: "health", metadata: { signature, problems: problems.map((item) => ({ key: item.key, status: item.status })) } } });
  console.warn(JSON.stringify({ level: "warn", event: "system_health_alert", signature }));
  return { problems: problems.length, alerted };
}
