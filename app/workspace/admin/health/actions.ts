"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/server/access";
import { actionError } from "@/server/action-feedback";
import { db } from "@/server/db";
import { kickOutbox } from "@/server/outbox";

/**
 * Puts a background task that gave up (DEAD) back in the queue. The handlers are idempotent,
 * so a retry repeats the same guarded provider call and cannot pay twice.
 */
export async function retryOutboxEvent(formData: FormData) {
  const user = await requireUser();
  if (!["ADMIN", "FINANCE"].includes(user.platformRole)) return actionError("Only Admin or Finance staff can retry background tasks.");
  const id = z.string().min(1).safeParse(formData.get("eventId"));
  if (!id.success) return actionError("This task could not be found. Refresh the page and try again.");
  const changed = await db.outboxEvent.updateMany({ where: { id: id.data, status: "DEAD" }, data: { status: "PENDING", attempts: 0, runAfter: new Date(), lockedUntil: null } });
  if (!changed.count) return actionError("This task is no longer waiting for a retry.");
  const event = await db.outboxEvent.findUnique({ where: { id: id.data }, select: { idempotencyKey: true } });
  await db.auditLog.create({ data: { actorId: user.id, action: "OUTBOX_EVENT_RETRIED", entityType: "OutboxEvent", entityId: id.data, metadata: { key: event?.idempotencyKey } } });
  if (event) kickOutbox(event.idempotencyKey);
  revalidatePath("/workspace/admin/health");
}
