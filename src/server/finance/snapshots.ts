import type { Prisma } from "@/generated/prisma/client";
import { currentFeeRate, resolveFeeSnapshot, type FeeSnapshot } from "@/server/finance/fees";
import { wholeToMinor } from "@/server/finance/money";
import { inSandboxPaymentScope } from "@/server/finance/sandbox";

type Tx = Prisma.TransactionClient;

/**
 * Takes the platform fee snapshot for an agreement version at the moment both parties accept it
 * (brief 13 item 1a), carrying forward the earlier rate when the amended milestone is unchanged
 * (item 1b). Call inside the acceptance transaction BEFORE the previous version is superseded.
 * Returns the fields to copy onto the milestone created from this version.
 */
export async function snapshotAgreementFee(tx: Tx, agreementId: string, now = new Date()) {
  const agreement = await tx.agreement.findUniqueOrThrow({ where: { id: agreementId }, select: { id: true, engagementId: true, engagement: { select: { project: { select: { organisationId: true } }, professional: { select: { userId: true } } } }, terms: { select: { id: true, amount: true, amountMinor: true, currency: true } } } });
  const terms = agreement.terms;
  if (!terms) return null;
  let amountMinor = terms.amountMinor;
  if (amountMinor === null) {
    try { amountMinor = wholeToMinor(terms.amount, terms.currency); } catch { return null; }
  }
  const previousAgreement = await tx.agreement.findFirst({ where: { engagementId: agreement.engagementId, status: "ACTIVE", id: { not: agreement.id } }, orderBy: { version: "desc" }, select: { milestones: { select: { amountMinor: true, currency: true, platformFeeBps: true, platformFeeMinMinor: true, platformFeeMaxMinor: true, feeSnapshotSource: true }, take: 1 } } });
  const previousMilestone = previousAgreement?.milestones[0] ?? null;
  const snapshot: FeeSnapshot | null = resolveFeeSnapshot({
    // With the production sandbox on, a configured rate applies only to tester-only payments.
    current: await inSandboxPaymentScope(tx, { organisationId: agreement.engagement.project.organisationId, professionalUserId: agreement.engagement.professional.userId }) ? await currentFeeRate(tx) : null,
    previous: previousMilestone ? { amountMinor: previousMilestone.amountMinor, assetCode: previousMilestone.currency, bps: previousMilestone.platformFeeBps, minMinor: previousMilestone.platformFeeMinMinor, maxMinor: previousMilestone.platformFeeMaxMinor, source: previousMilestone.feeSnapshotSource } : null,
    amountMinor,
    assetCode: terms.currency,
  });
  if (!snapshot) return null;
  const fields = { platformFeeBps: snapshot.bps, platformFeeMinMinor: snapshot.minMinor, platformFeeMaxMinor: snapshot.maxMinor, feeSnapshotSource: `${snapshot.origin}:${snapshot.source}`.slice(0, 200), feeSnapshotAt: now };
  await tx.agreementVersion.update({ where: { id: terms.id }, data: fields });
  return fields;
}
