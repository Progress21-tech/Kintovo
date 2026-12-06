import type { FinancialVerificationStatus } from "@/generated/prisma/enums";
import { isProductionDeployment, productionSandboxEnabled } from "@/server/finance/escrow-provider";

/**
 * Financial verification permissions (DR-002 decision 7; docs/finance/15 §4.2).
 *
 * Separate from profile trust reviews. Browsing, profiles and drafts never need financial
 * verification. A status change never takes money already in escrow: it only stops new
 * financial actions, and holds releases where the table says "held".
 */
export type FinancialAction =
  | "ACCEPT_PAYMENT_TERMS"
  | "FUND_MILESTONE"
  | "START_FUNDED_WORK"
  | "RECEIVE_RELEASE"
  | "CHANGE_BANK_DETAILS";

export type Permission = "ALLOWED" | "DENIED" | "HELD";

const TABLE: Record<FinancialVerificationStatus, Record<FinancialAction, Permission>> = {
  NOT_STARTED: { ACCEPT_PAYMENT_TERMS: "DENIED", FUND_MILESTONE: "DENIED", START_FUNDED_WORK: "DENIED", RECEIVE_RELEASE: "DENIED", CHANGE_BANK_DETAILS: "DENIED" },
  PENDING: { ACCEPT_PAYMENT_TERMS: "DENIED", FUND_MILESTONE: "DENIED", START_FUNDED_WORK: "DENIED", RECEIVE_RELEASE: "DENIED", CHANGE_BANK_DETAILS: "DENIED" },
  VERIFIED: { ACCEPT_PAYMENT_TERMS: "ALLOWED", FUND_MILESTONE: "ALLOWED", START_FUNDED_WORK: "ALLOWED", RECEIVE_RELEASE: "ALLOWED", CHANGE_BANK_DETAILS: "ALLOWED" },
  REQUIRES_REVIEW: { ACCEPT_PAYMENT_TERMS: "DENIED", FUND_MILESTONE: "DENIED", START_FUNDED_WORK: "ALLOWED", RECEIVE_RELEASE: "HELD", CHANGE_BANK_DETAILS: "DENIED" },
  RESTRICTED: { ACCEPT_PAYMENT_TERMS: "DENIED", FUND_MILESTONE: "DENIED", START_FUNDED_WORK: "DENIED", RECEIVE_RELEASE: "HELD", CHANGE_BANK_DETAILS: "DENIED" },
  REJECTED: { ACCEPT_PAYMENT_TERMS: "DENIED", FUND_MILESTONE: "DENIED", START_FUNDED_WORK: "DENIED", RECEIVE_RELEASE: "DENIED", CHANGE_BANK_DETAILS: "DENIED" },
  EXPIRED: { ACCEPT_PAYMENT_TERMS: "DENIED", FUND_MILESTONE: "DENIED", START_FUNDED_WORK: "ALLOWED", RECEIVE_RELEASE: "ALLOWED", CHANGE_BANK_DETAILS: "DENIED" },
};

export type VerificationView = { status: FinancialVerificationStatus; expiresAt?: Date | null; bankAccountVerifiedAt?: Date | null; environment?: "SANDBOX" | "LIVE" | null } | null;

/**
 * The status that applies now: missing → NOT_STARTED; a past expiry turns VERIFIED into EXPIRED.
 * A SANDBOX result (Stage 5B test credentials) counts as NOT_STARTED in a production deployment,
 * so test identity checks can never unlock real financial actions. Exception: with the production
 * sandbox on (KINTOVO_PRODUCTION_SANDBOX=true), SANDBOX results count. Only named testers can
 * create them, and the payment model applies only to tester-only payments (inSandboxPaymentScope).
 * Switching the production sandbox off makes every SANDBOX result NOT_STARTED again.
 */
export function strictLiveDeployment() {
  return isProductionDeployment() && !productionSandboxEnabled();
}

export function effectiveStatus(verification: VerificationView, now = new Date(), production = strictLiveDeployment()): FinancialVerificationStatus {
  if (!verification) return "NOT_STARTED";
  if (production && verification.environment === "SANDBOX") return "NOT_STARTED";
  if (verification.status === "VERIFIED" && verification.expiresAt && verification.expiresAt <= now) return "EXPIRED";
  return verification.status;
}

/**
 * Whether a subject may take a financial action. Receiving a release also needs a verified bank
 * account (DR-002 decision 13); without one the release is held, not refused.
 */
export function financialPermission(action: FinancialAction, verification: VerificationView, now = new Date(), production = strictLiveDeployment()): Permission {
  const permission = TABLE[effectiveStatus(verification, now, production)][action];
  if (action === "RECEIVE_RELEASE" && permission === "ALLOWED" && !verification?.bankAccountVerifiedAt) return "HELD";
  return permission;
}

export function permissionTable() { return TABLE; }
