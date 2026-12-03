/**
 * The earlier fee calculator deducted the provider fee (and, with feePayer "RECIPIENT", the
 * platform fee) from the professional's amount. That contradicted DR-001 B (audit issue 1) and
 * was removed in Stage 5A. The corrected calculator adds the fee and any disclosed charges on top
 * of the milestone, in exact minor units: see src/server/finance/fees.ts.
 */
export { calculateMilestoneCharge } from "@/server/finance/fees";
