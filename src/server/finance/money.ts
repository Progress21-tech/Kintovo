/**
 * Exact money handling (Stage 5A, DR-002). Amounts are BigInt counts of the asset's minor unit
 * (kobo, cents). No floating-point arithmetic is used anywhere in this module.
 *
 * Asset registry: which currencies the product may use for what.
 * - "contract": an agreement may be priced in it.
 * - "payment": real collection, escrow and payout may use it. NGN only for the pilot (DR-002
 *   decision 5). USD, GBP and EUR stay contract currencies. USDT is not a contract or payment
 *   asset (decision 6 and the CBN virtual-asset position); it is listed so the ledger can refuse it.
 */
export type AssetCode = "NGN" | "USD" | "GBP" | "EUR" | "USDT";
export type AssetInfo = { code: AssetCode; kind: "FIAT" | "DIGITAL_ASSET"; decimals: number; contract: boolean; payment: boolean; network?: string };

export const ASSETS: Record<AssetCode, AssetInfo> = {
  NGN: { code: "NGN", kind: "FIAT", decimals: 2, contract: true, payment: true },
  USD: { code: "USD", kind: "FIAT", decimals: 2, contract: true, payment: false },
  GBP: { code: "GBP", kind: "FIAT", decimals: 2, contract: true, payment: false },
  EUR: { code: "EUR", kind: "FIAT", decimals: 2, contract: true, payment: false },
  USDT: { code: "USDT", kind: "DIGITAL_ASSET", decimals: 6, contract: false, payment: false },
};

export class MoneyError extends Error {
  constructor(message: string) { super(message); this.name = "MoneyError"; }
}

export function assetInfo(code: string): AssetInfo {
  const asset = (ASSETS as Record<string, AssetInfo | undefined>)[code];
  if (!asset) throw new MoneyError(`Unknown asset "${code}".`);
  return asset;
}

/** Refuses any asset that is not approved for real collection, escrow or payout. */
export function assertPaymentAsset(code: string) {
  const asset = assetInfo(code);
  if (!asset.payment) throw new MoneyError(`${code} is not enabled for payments. The pilot is NGN only (DR-002 decision 5).`);
  return asset;
}

const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const BPS = BigInt(10_000);

/**
 * Parses a decimal string exactly ("1234.5" → 123450 kobo). Rejects more decimals than the
 * asset allows instead of rounding, and rejects exponents, signs and thousands separators.
 */
export function parseMinor(text: string, code: string): bigint {
  const { decimals } = assetInfo(code);
  const value = text.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  if (!match) throw new MoneyError(`"${text}" is not a valid amount.`);
  const fraction = match[2] ?? "";
  if (fraction.length > decimals) throw new MoneyError(`${code} amounts have at most ${decimals} decimal places.`);
  return BigInt(match[1]) * TEN ** BigInt(decimals) + BigInt((fraction + "0".repeat(decimals)).slice(0, decimals) || "0");
}

/** Formats minor units as a plain decimal string ("123450" kobo → "1234.50"). */
export function formatMinor(amountMinor: bigint, code: string): string {
  const { decimals } = assetInfo(code);
  const negative = amountMinor < ZERO;
  const digits = (negative ? -amountMinor : amountMinor).toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = decimals ? `.${digits.slice(digits.length - decimals)}` : "";
  return `${negative ? "-" : ""}${whole}${fraction}`;
}

/** Converts a whole-unit integer (the legacy `Int amount` columns) to exact minor units. */
export function wholeToMinor(amount: number, code: string): bigint {
  const { decimals } = assetInfo(code);
  if (!Number.isSafeInteger(amount)) throw new MoneyError("Whole-unit amounts must be safe integers.");
  return BigInt(amount) * TEN ** BigInt(decimals);
}

/** Integer division rounding half up (away from zero for the half). Inputs must be non-negative. */
export function divideHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= ZERO) throw new MoneyError("Denominator must be positive.");
  if (numerator < ZERO) throw new MoneyError("Amounts must not be negative.");
  return (numerator * TWO + denominator) / (denominator * TWO);
}

/** amount × bps / 10,000, rounded half up to the minor unit. */
export function applyBpsHalfUp(amountMinor: bigint, bps: number): bigint {
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) throw new MoneyError("Rates must be whole basis points between 0 and 10000.");
  return divideHalfUp(amountMinor * BigInt(bps), BPS);
}

/** total × part / whole, rounded half up (used for pro-rata fee recognition). */
export function prorateHalfUp(total: bigint, part: bigint, whole: bigint): bigint {
  if (part < ZERO || part > whole) throw new MoneyError("The part must be between zero and the whole.");
  if (whole === ZERO) return ZERO;
  return divideHalfUp(total * part, whole);
}

export const minor = { ZERO, ONE };
