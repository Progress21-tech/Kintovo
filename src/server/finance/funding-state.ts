import type { FundingModel, FundingStatus } from "@/generated/prisma/enums";

/**
 * Funding state machine (DR-002; docs/finance/15 §3). Pure: no database, no provider.
 *
 * Two models share one status set:
 * - THIRD_PARTY_ESCROW (preferred): the business funds the milestone before work; an authorised
 *   third party holds the money; approval instructs release.
 * - PAY_AFTER_APPROVAL (documented fallback, DR-001 A): approval makes the milestone due; the
 *   business then pays.
 * Kintovo never holds the money in either model.
 */
const ESCROW: Partial<Record<FundingStatus, FundingStatus[]>> = {
  NOT_FUNDED: ["FUNDING_REQUESTED", "CANCELLED"],
  FUNDING_REQUESTED: ["FUNDED_IN_ESCROW", "FUNDING_FAILED", "CANCELLED"],
  FUNDING_FAILED: ["FUNDING_REQUESTED", "CANCELLED"],
  FUNDED_IN_ESCROW: ["RELEASE_REQUESTED", "ON_HOLD_DISPUTE", "REFUND_REQUESTED", "SPLIT_REQUESTED"],
  ON_HOLD_DISPUTE: ["RELEASE_REQUESTED", "REFUND_REQUESTED", "SPLIT_REQUESTED"],
  RELEASE_REQUESTED: ["RELEASED", "FUNDED_IN_ESCROW"],
  REFUND_REQUESTED: ["REFUNDED", "FUNDED_IN_ESCROW"],
  SPLIT_REQUESTED: ["PARTIALLY_RELEASED", "FUNDED_IN_ESCROW"],
};

const PAY_AFTER_APPROVAL: Partial<Record<FundingStatus, FundingStatus[]>> = {
  NOT_FUNDED: ["DUE", "ON_HOLD_DISPUTE", "CANCELLED"],
  DUE: ["PAYMENT_INITIATED", "ON_HOLD_DISPUTE", "CANCELLED"],
  PAYMENT_INITIATED: ["COLLECTED", "PAYMENT_FAILED"],
  PAYMENT_FAILED: ["PAYMENT_INITIATED", "ON_HOLD_DISPUTE", "CANCELLED"],
  ON_HOLD_DISPUTE: ["DUE", "CANCELLED"],
  COLLECTED: ["PAID_TO_PROFESSIONAL", "REFUND_REQUESTED", "CHARGED_BACK"],
  PAID_TO_PROFESSIONAL: ["CHARGED_BACK"],
  REFUND_REQUESTED: ["REFUNDED", "COLLECTED"],
};

export function allowedNext(model: FundingModel, from: FundingStatus): FundingStatus[] {
  return (model === "THIRD_PARTY_ESCROW" ? ESCROW : PAY_AFTER_APPROVAL)[from] ?? [];
}

export function canTransitionFunding(model: FundingModel, from: FundingStatus, to: FundingStatus) {
  return allowedNext(model, from).includes(to);
}

export class FundingTransitionError extends Error {
  constructor(model: FundingModel, from: FundingStatus, to: FundingStatus) {
    super(`A ${model} funding cannot move from ${from} to ${to}.`);
    this.name = "FundingTransitionError";
  }
}

export function assertTransition(model: FundingModel, from: FundingStatus, to: FundingStatus) {
  if (!canTransitionFunding(model, from, to)) throw new FundingTransitionError(model, from, to);
}

/** States in which the money is confirmed as secured by the third party (escrow model). */
export const ESCROW_SECURED: FundingStatus[] = ["FUNDED_IN_ESCROW", "ON_HOLD_DISPUTE", "RELEASE_REQUESTED", "REFUND_REQUESTED", "SPLIT_REQUESTED"];

/**
 * The funded-work gate (DR-002 decision 1): under escrow, a professional may start a milestone
 * only once the provider has confirmed the funds are secured. A milestone without a funding
 * record (no payment model active) is not gated here.
 */
export function canStartFundedWork(funding: { model: FundingModel; status: FundingStatus } | null) {
  if (!funding) return { allowed: true as const };
  if (funding.model !== "THIRD_PARTY_ESCROW") return { allowed: true as const };
  if (ESCROW_SECURED.includes(funding.status) || funding.status === "RELEASED" || funding.status === "PARTIALLY_RELEASED") return { allowed: true as const };
  return { allowed: false as const, reason: "This milestone has not been funded yet. Work can start once the escrow provider confirms the business's payment is secured." };
}

export const TERMINAL: FundingStatus[] = ["RELEASED", "REFUNDED", "PARTIALLY_RELEASED", "PAID_TO_PROFESSIONAL", "CHARGED_BACK", "CANCELLED"];

/**
 * Path from the local status to the provider-reported status, so a late or out-of-order event
 * (for example "released" arriving before "funded") is applied as a valid sequence of steps.
 * Returns null when the provider's status cannot be reached from the local one.
 */
export function pathTo(model: FundingModel, from: FundingStatus, to: FundingStatus): FundingStatus[] | null {
  if (from === to) return [];
  const seen = new Set<FundingStatus>([from]);
  const queue: { status: FundingStatus; path: FundingStatus[] }[] = [{ status: from, path: [] }];
  while (queue.length) {
    const { status, path } = queue.shift()!;
    for (const next of allowedNext(model, status)) {
      if (seen.has(next)) continue;
      const nextPath = [...path, next];
      if (next === to) return nextPath;
      seen.add(next);
      queue.push({ status: next, path: nextPath });
    }
  }
  return null;
}
