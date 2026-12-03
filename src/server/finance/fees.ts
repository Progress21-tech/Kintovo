import { applyBpsHalfUp, assetInfo, MoneyError } from "@/server/finance/money";

/**
 * Platform fee rules (DR-001 B and C; DR-002 with brief 13 items 1a, 1b and 3).
 * - The business pays the fee on top. The professional's amount is never reduced.
 * - Fee = final agreed milestone amount × rate, rounded half up to the minor unit. The basis
 *   excludes provider charges and VAT.
 * - The rate is snapshotted when both parties accept an agreement version. An unchanged milestone
 *   keeps its earlier snapshot; a new or repriced milestone takes the rate in force at acceptance.
 * - Optional minimum and maximum fees are supported but have no approved values.
 *
 * No rate is approved yet (DR-003 pending). With no configured rate, nothing is snapshotted and
 * a funding record cannot be created, so no fee can be charged by accident.
 */
export type FeeRate = { bps: number; minMinor: bigint | null; maxMinor: bigint | null; source: string };
export type FeeSnapshot = FeeRate & { origin: "CURRENT_RATE" | "CARRIED_FORWARD" };

export const PLATFORM_FEE_SETTING = "platform_fee";
export const VAT_ON_FEE_SETTING = "vat_on_platform_fee";

type SettingRow = { key: string; value: unknown; updatedAt: Date } | null;
type SettingsReader = { platformSetting: { findUnique(args: { where: { key: string } }): Promise<SettingRow> } };

function optionalMinor(value: unknown, field: string): bigint | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return BigInt(value);
  throw new MoneyError(`${field} must be a whole number of minor units.`);
}

/** Validates a stored `platform_fee` setting: { bps, minMinor?, maxMinor? }. */
export function parseFeeSetting(value: unknown, source: string): FeeRate {
  if (!value || typeof value !== "object") throw new MoneyError("The platform fee setting is malformed.");
  const record = value as Record<string, unknown>;
  const bps = record.bps;
  if (typeof bps !== "number" || !Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) throw new MoneyError("The platform fee rate must be whole basis points between 0 and 10000.");
  const minMinor = optionalMinor(record.minMinor, "minMinor");
  const maxMinor = optionalMinor(record.maxMinor, "maxMinor");
  if (minMinor !== null && maxMinor !== null && minMinor > maxMinor) throw new MoneyError("The minimum fee is above the maximum fee.");
  return { bps, minMinor, maxMinor, source };
}

/** The rate in force, or null when none is configured (the case until DR-003). */
export async function currentFeeRate(client: SettingsReader): Promise<FeeRate | null> {
  const row = await client.platformSetting.findUnique({ where: { key: PLATFORM_FEE_SETTING } });
  if (!row) return null;
  return parseFeeSetting(row.value, `${PLATFORM_FEE_SETTING}@${row.updatedAt.toISOString()}`);
}

/** VAT on the platform fee in basis points, or 0 until counsel confirms it (register item 12). */
export async function vatOnFeeBps(client: SettingsReader): Promise<number> {
  const row = await client.platformSetting.findUnique({ where: { key: VAT_ON_FEE_SETTING } });
  if (!row) return 0;
  const bps = (row.value as Record<string, unknown> | null)?.bps;
  if (typeof bps !== "number" || !Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) throw new MoneyError("The VAT setting is malformed.");
  return bps;
}

/**
 * Chooses the snapshot for a milestone created from an accepted agreement version (items 1a, 1b).
 * `previous` is the snapshot of the milestone this version amends, if any.
 */
export function resolveFeeSnapshot(input: {
  current: FeeRate | null;
  previous: { amountMinor: bigint | null; assetCode: string; bps: number | null; minMinor: bigint | null; maxMinor: bigint | null; source: string | null } | null;
  amountMinor: bigint;
  assetCode: string;
}): FeeSnapshot | null {
  const { previous } = input;
  if (previous && previous.bps !== null && previous.amountMinor === input.amountMinor && previous.assetCode === input.assetCode) {
    return { bps: previous.bps, minMinor: previous.minMinor, maxMinor: previous.maxMinor, source: previous.source ?? "carried-forward", origin: "CARRIED_FORWARD" };
  }
  if (!input.current) return null;
  return { ...input.current, origin: "CURRENT_RATE" };
}

export type ChargeLine = { kind: string; amountMinor: bigint };
export type MilestoneCharge = {
  assetCode: string;
  milestoneMinor: bigint;
  recipientMinor: bigint;
  platformFeeMinor: bigint;
  vatOnFeeMinor: bigint;
  businessCharges: ChargeLine[];
  businessChargesMinor: bigint;
  totalDueMinor: bigint;
  feeBps: number;
};

/**
 * What the business is asked to pay for one milestone, as separate lines (DR-002 decision 3:
 * the business bears disclosed payment, escrow and payout charges). The professional always
 * receives exactly the milestone amount.
 */
export function calculateMilestoneCharge(input: { milestoneMinor: bigint; assetCode: string; rate: Pick<FeeRate, "bps" | "minMinor" | "maxMinor">; vatBps?: number; businessCharges?: ChargeLine[] }): MilestoneCharge {
  assetInfo(input.assetCode);
  if (input.milestoneMinor <= BigInt(0)) throw new MoneyError("The milestone amount must be positive.");
  let fee = applyBpsHalfUp(input.milestoneMinor, input.rate.bps);
  if (input.rate.minMinor !== null && fee < input.rate.minMinor) fee = input.rate.minMinor;
  if (input.rate.maxMinor !== null && fee > input.rate.maxMinor) fee = input.rate.maxMinor;
  const vat = applyBpsHalfUp(fee, input.vatBps ?? 0);
  const charges = (input.businessCharges ?? []).map((line) => {
    if (line.amountMinor < BigInt(0)) throw new MoneyError("Charges must not be negative.");
    return line;
  });
  const chargesTotal = charges.reduce((sum, line) => sum + line.amountMinor, BigInt(0));
  return {
    assetCode: input.assetCode,
    milestoneMinor: input.milestoneMinor,
    recipientMinor: input.milestoneMinor,
    platformFeeMinor: fee,
    vatOnFeeMinor: vat,
    businessCharges: charges,
    businessChargesMinor: chargesTotal,
    totalDueMinor: input.milestoneMinor + fee + vat + chargesTotal,
    feeBps: input.rate.bps,
  };
}
