import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/server/db";

/**
 * Payment-processor fee estimate (Stage 5B audit fix H2; DR-002 decision 3).
 *
 * For the pay-after-approval model, the business pays the processor's fee as a disclosed line
 * ("Payment processing"), so neither Kintovo's fee nor the professional's milestone is reduced.
 * The processor takes its fee from Kintovo's split share, so that share must always cover it.
 *
 * The default is Paystack's published Nigerian local-card price as recorded in Stage 4 research
 * (1.5% + NGN 100, the NGN 100 waived under NGN 2,500, capped at NGN 2,000). It was NOT
 * re-verified (paystack.com refuses automated access) and is listed as a Paystack question in
 * docs/finance/24 §6. The `processor_fee_estimate` setting overrides it. All amounts are kobo.
 */
export const PROCESSOR_FEE_SETTING = "processor_fee_estimate";

export type ProcessorFeeEstimate = { bps: number; flatMinor: bigint; flatWaivedBelowMinor: bigint | null; capMinor: bigint | null };

export const DEFAULT_PROCESSOR_FEE: ProcessorFeeEstimate = { bps: 150, flatMinor: BigInt(10_000), flatWaivedBelowMinor: BigInt(250_000), capMinor: BigInt(200_000) };

const kobo = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : null);

export async function processorFeeEstimate(client: Prisma.TransactionClient | typeof db = db): Promise<ProcessorFeeEstimate> {
  const row = await client.platformSetting.findUnique({ where: { key: PROCESSOR_FEE_SETTING } });
  const v = (row?.value ?? {}) as Record<string, unknown>;
  const bps = typeof v.bps === "number" && Number.isInteger(v.bps) && v.bps >= 0 && v.bps <= 1000 ? v.bps : DEFAULT_PROCESSOR_FEE.bps;
  return {
    bps,
    flatMinor: kobo(v.flatMinor) ?? DEFAULT_PROCESSOR_FEE.flatMinor,
    flatWaivedBelowMinor: v.flatWaivedBelowMinor === null ? null : kobo(v.flatWaivedBelowMinor) ?? DEFAULT_PROCESSOR_FEE.flatWaivedBelowMinor,
    capMinor: v.capMinor === null ? null : kobo(v.capMinor) ?? DEFAULT_PROCESSOR_FEE.capMinor,
  };
}

/** The processor's expected fee on a charge of `totalMinor`, rounded UP (never under-estimated). */
export function processorFee(totalMinor: bigint, est: ProcessorFeeEstimate) {
  const pct = (totalMinor * BigInt(est.bps) + BigInt(9_999)) / BigInt(10_000);
  const flat = est.flatWaivedBelowMinor !== null && totalMinor < est.flatWaivedBelowMinor ? BigInt(0) : est.flatMinor;
  const fee = pct + flat;
  return est.capMinor !== null && fee > est.capMinor ? est.capMinor : fee;
}

/**
 * The charge to add to `baseMinor` so that it covers the processor's fee on the whole payment
 * (base + charge): the smallest c with c >= processorFee(base + c). Converges in a few steps.
 */
export function processorChargeFor(baseMinor: bigint, est: ProcessorFeeEstimate) {
  let charge = processorFee(baseMinor, est);
  for (let i = 0; i < 20; i += 1) {
    const needed = processorFee(baseMinor + charge, est);
    if (needed <= charge) return charge;
    charge = needed;
  }
  return charge;
}
