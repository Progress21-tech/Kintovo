"use server";

import { revalidatePath } from "next/cache";
import { actionError, issueMessage } from "@/server/action-feedback";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/server/access";
import { db } from "@/server/db";

export async function updateAccountAccess(formData: FormData) {
  const actor = await requireUser();
  if (actor.platformRole !== "ADMIN") redirect("/workspace");
  const parsed = z.object({
    userId: z.string().min(1),
    action: z.enum(["SUSPEND", "RESTORE", "BAN"]),
    reason: z.string().trim().min(8).max(1000),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return actionError(issueMessage(parsed.error, "Choose an action and add a reason."));
  if (parsed.data.userId === actor.id) return actionError("You cannot change access for your own account.");
  const target = await db.user.findUnique({ where: { id: parsed.data.userId }, select: { id: true, disabledAt: true, bannedAt: true } });
  if (!target || target.bannedAt && parsed.data.action !== "BAN") return actionError("This account could not be found, or it has been banned and cannot be changed.");
  const now = new Date();
  const change = parsed.data.action === "SUSPEND"
    ? { disabledAt: now }
    : parsed.data.action === "RESTORE"
      ? { disabledAt: null }
      : { disabledAt: now, bannedAt: now, banReason: parsed.data.reason };
  if (parsed.data.action === "SUSPEND" && target.disabledAt || parsed.data.action === "RESTORE" && !target.disabledAt || parsed.data.action === "BAN" && target.bannedAt) return actionError("The account is already in that state.");
  await db.$transaction([
    db.user.update({ where: { id: target.id }, data: change }),
    db.auditLog.create({
      data: {
        actorId: actor.id,
        action: `ACCOUNT_${parsed.data.action}`,
        entityType: "User",
        entityId: target.id,
        metadata: { reason: parsed.data.reason },
      },
    }),
  ]);
  revalidatePath("/workspace/admin");
  revalidatePath("/workspace/admin/users");
}

export async function changePlatformRole(formData: FormData) {
  const actor = await requireUser();
  if (actor.platformRole !== "ADMIN") redirect("/workspace");
  const parsed = z.object({
    userId: z.string().min(1),
    platformRole: z.enum(["USER", "OPERATIONS", "FINANCE", "ADMIN"]),
  }).safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return actionError(issueMessage(parsed.error, "Choose a platform role."));
  if (parsed.data.userId === actor.id) return actionError("You cannot change your own platform role.");
  const target = await db.user.findUnique({
    where: { id: parsed.data.userId },
    select: { id: true, platformRole: true, bannedAt: true, disabledAt: true },
  });
  if (!target || target.platformRole === parsed.data.platformRole) return actionError("This account could not be found, or it already has that role.");
  await db.$transaction([
    db.user.update({
      where: { id: target.id },
      data: { platformRole: parsed.data.platformRole },
    }),
    db.auditLog.create({
      data: {
        actorId: actor.id,
        action: "ACCOUNT_PLATFORM_ROLE_CHANGED",
        entityType: "User",
        entityId: target.id,
        metadata: {
          from: target.platformRole,
          to: parsed.data.platformRole,
        },
      },
    }),
  ]);
  revalidatePath("/workspace/admin");
  revalidatePath("/workspace/admin/users");
  revalidatePath("/workspace/operations");
}
