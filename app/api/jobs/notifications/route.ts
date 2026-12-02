import { db } from "@/server/db";
import { deliverPendingNotificationEmails, notify } from "@/server/notifications";
import { sendNotificationEmail } from "@/server/email";
import { alertOnSystemHealth } from "@/server/system-health";
import { isAuthorisedJobRequest } from "@/server/job-auth";
import { reportError, runJob } from "@/server/ops";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Scheduled job (call every 10–15 minutes from a cron service with
 * `Authorization: Bearer $JOB_SECRET`). Sends task-deadline reminders once per task
 * and delivers opted-in notification emails. Each run is recorded (System health,
 * /api/health/jobs).
 */
export async function POST(request: Request) {
  return runNotificationJob(request);
}

/** Vercel Cron calls scheduled paths with GET (see vercel.json). */
export async function GET(request: Request) {
  return runNotificationJob(request);
}

async function runNotificationJob(request: Request) {
  if (!isAuthorisedJobRequest(request)) return Response.json({ error: "Unauthorised" }, { status: 401 });
  let result;
  try {
    result = await runJob("notifications", async () => ({ reminders: await sendTaskReminders(), email: await deliverPendingNotificationEmails(100) }));
  } catch {
    return Response.json({ error: "The job failed. It has been reported." }, { status: 500 });
  }
  // Operational alert digest for Admins (stuck payments, failed provisioning, missing config,
  // late jobs). It runs after this run is recorded, so it does not report its own job as late.
  // A failure here must not hide the reminder and email results above.
  const health = await alertOnSystemHealth(sendNotificationEmail).catch(async (error) => {
    await reportError("health_alert_failed", error);
    return { error: "health check failed" };
  });
  return Response.json({ ...result, health });
}

/** Sends a task-deadline reminder once per task due within 24 hours. */
async function sendTaskReminders() {
  const now = new Date();
  const soon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const tasks = await db.projectTask.findMany({
    where: { dueAt: { gte: now, lte: soon }, status: { in: ["TODO", "IN_PROGRESS", "BLOCKED"] }, assigneeProfileId: { not: null }, project: { status: "ACTIVE" } },
    include: { assignee: { select: { userId: true } } },
    take: 500,
  });
  let reminders = 0;
  for (const task of tasks) {
    if (!task.assignee) continue;
    const href = `/workspace/projects/${task.projectId}#task-${task.id}`;
    const exists = await db.notification.findFirst({ where: { userId: task.assignee.userId, href, title: "Task due within 24 hours" }, select: { id: true } });
    if (exists) continue;
    await notify(db, { userId: task.assignee.userId, category: "TASK", title: "Task due within 24 hours", body: `“${task.title}” is due ${task.dueAt!.toLocaleString("en-NG")}.`, href });
    reminders += 1;
  }
  return reminders;
}
