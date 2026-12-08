import { db } from "@/server/db";

function dailyLimit(value: string | undefined, fallback: number) {
  const limit = Number(value);
  return value?.trim() && Number.isSafeInteger(limit) && limit >= 0 ? limit : fallback;
}

export function aiDailyLimits() {
  return {
    perUser: dailyLimit(process.env.AI_DAILY_USER_LIMIT, 30),
    platform: dailyLimit(process.env.AI_DAILY_PLATFORM_LIMIT, 300),
  };
}

export function aiDayStart(now = new Date()) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export type AiFeature = "PROJECT_SCOPE" | "PROJECT_PLAN" | "PROJECT_PLAN_SECTION" | "SPECIALIST_PROFILE" | "CREATOR_PROFILE";

/** Count reservations, including unfinished attempts. Never hold the lock during a provider call. */
export async function reserveAiAttempt(input: { userId: string; organisationId?: string; feature: AiFeature; model: string; promptVersion: string }) {
  const limits = aiDailyLimits();
  if (!limits.platform || !limits.perUser) return null;
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('kintovo:ai:daily-quota'))`;
    const [clock] = await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp() AS now`;
    const createdAt = { gte: aiDayStart(clock.now) };
    const platform = await tx.aiRequest.count({ where: { createdAt } });
    if (platform >= limits.platform) return null;
    const perUser = await tx.aiRequest.count({ where: { createdAt, userId: input.userId } });
    if (perUser >= limits.perUser) return null;
    return tx.aiRequest.create({ data: { ...input, createdAt: clock.now }, select: { id: true } });
  }, { maxWait: 2000, timeout: 4000 });
}
