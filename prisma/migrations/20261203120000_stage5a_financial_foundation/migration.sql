-- Stage 5A financial foundation (DR-002, approved 3 December 2026).
-- Expand-only: new nullable columns, new tables and enums, a backfill and a trigger. Nothing is
-- dropped, renamed or retyped; the existing whole-unit "amount" columns stay authoritative for
-- the running code until a later contract step.

-- CreateEnum
CREATE TYPE "FundingModel" AS ENUM ('THIRD_PARTY_ESCROW', 'PAY_AFTER_APPROVAL');

-- CreateEnum
CREATE TYPE "FundingStatus" AS ENUM ('NOT_FUNDED', 'FUNDING_REQUESTED', 'FUNDING_FAILED', 'FUNDED_IN_ESCROW', 'ON_HOLD_DISPUTE', 'RELEASE_REQUESTED', 'RELEASED', 'REFUND_REQUESTED', 'REFUNDED', 'SPLIT_REQUESTED', 'PARTIALLY_RELEASED', 'DUE', 'PAYMENT_INITIATED', 'PAYMENT_FAILED', 'COLLECTED', 'PAID_TO_PROFESSIONAL', 'CHARGED_BACK', 'CANCELLED');

-- CreateEnum
CREATE TYPE "FinancialVerificationStatus" AS ENUM ('NOT_STARTED', 'PENDING', 'VERIFIED', 'REQUIRES_REVIEW', 'RESTRICTED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "FinancialVerificationKind" AS ENUM ('INDIVIDUAL_KYC', 'BUSINESS_KYB');

-- CreateEnum
CREATE TYPE "ProviderEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'REJECTED', 'FAILED');

-- AlterTable
ALTER TABLE "AgreementVersion" ADD COLUMN     "amountMinor" BIGINT,
ADD COLUMN     "feeSnapshotAt" TIMESTAMP(3),
ADD COLUMN     "feeSnapshotSource" TEXT,
ADD COLUMN     "platformFeeBps" INTEGER,
ADD COLUMN     "platformFeeMaxMinor" BIGINT,
ADD COLUMN     "platformFeeMinMinor" BIGINT;

-- AlterTable
ALTER TABLE "CompensationObligation" ADD COLUMN     "amountMinor" BIGINT,
ADD COLUMN     "feeSnapshotSource" TEXT,
ADD COLUMN     "platformFeeBps" INTEGER,
ADD COLUMN     "platformFeeMinor" BIGINT;

-- AlterTable
ALTER TABLE "Milestone" ADD COLUMN     "amountMinor" BIGINT,
ADD COLUMN     "feeSnapshotAt" TIMESTAMP(3),
ADD COLUMN     "feeSnapshotSource" TEXT,
ADD COLUMN     "platformFeeBps" INTEGER,
ADD COLUMN     "platformFeeMaxMinor" BIGINT,
ADD COLUMN     "platformFeeMinMinor" BIGINT;

-- AlterTable
ALTER TABLE "MilestoneSettlementProposal" ADD COLUMN     "amountMinor" BIGINT;

-- CreateTable
CREATE TABLE "MilestoneFunding" (
    "id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "milestoneId" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "recipientUserId" TEXT NOT NULL,
    "model" "FundingModel" NOT NULL,
    "status" "FundingStatus" NOT NULL DEFAULT 'NOT_FUNDED',
    "assetCode" TEXT NOT NULL,
    "milestoneAmountMinor" BIGINT NOT NULL,
    "platformFeeBps" INTEGER,
    "platformFeeMinor" BIGINT NOT NULL DEFAULT 0,
    "vatMinor" BIGINT NOT NULL DEFAULT 0,
    "businessChargesMinor" BIGINT NOT NULL DEFAULT 0,
    "totalDueMinor" BIGINT NOT NULL,
    "fundedMinor" BIGINT NOT NULL DEFAULT 0,
    "releasedMinor" BIGINT NOT NULL DEFAULT 0,
    "refundedMinor" BIGINT NOT NULL DEFAULT 0,
    "feeRecognisedMinor" BIGINT NOT NULL DEFAULT 0,
    "feeReversedMinor" BIGINT NOT NULL DEFAULT 0,
    "provider" TEXT NOT NULL,
    "providerReference" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT true,
    "holdReason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "statusChangedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MilestoneFunding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MilestoneFundingEvent" (
    "id" TEXT NOT NULL,
    "fundingId" TEXT NOT NULL,
    "fromStatus" "FundingStatus" NOT NULL,
    "toStatus" "FundingStatus" NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT,
    "providerEventId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MilestoneFundingEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "reference" TEXT,
    "payloadHash" TEXT NOT NULL,
    "status" "ProviderEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "note" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "ProviderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationRun" (
    "id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "provider" TEXT,
    "checked" INTEGER NOT NULL DEFAULT 0,
    "issueCount" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ReconciliationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconciliationItem" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "expected" TEXT,
    "actual" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReconciliationItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialVerification" (
    "id" TEXT NOT NULL,
    "kind" "FinancialVerificationKind" NOT NULL,
    "userId" TEXT,
    "organisationId" TEXT,
    "status" "FinancialVerificationStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "provider" TEXT,
    "providerReference" TEXT,
    "reasonCode" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "bankAccountVerifiedAt" TIMESTAMP(3),
    "bankAccountReference" TEXT,
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialVerification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MilestoneFunding_reference_key" ON "MilestoneFunding"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "MilestoneFunding_milestoneId_key" ON "MilestoneFunding"("milestoneId");

-- CreateIndex
CREATE INDEX "MilestoneFunding_status_statusChangedAt_idx" ON "MilestoneFunding"("status", "statusChangedAt");

-- CreateIndex
CREATE INDEX "MilestoneFunding_organisationId_idx" ON "MilestoneFunding"("organisationId");

-- CreateIndex
CREATE INDEX "MilestoneFunding_recipientUserId_idx" ON "MilestoneFunding"("recipientUserId");

-- CreateIndex
CREATE UNIQUE INDEX "MilestoneFunding_provider_providerReference_key" ON "MilestoneFunding"("provider", "providerReference");

-- CreateIndex
CREATE UNIQUE INDEX "MilestoneFundingEvent_idempotencyKey_key" ON "MilestoneFundingEvent"("idempotencyKey");

-- CreateIndex
CREATE INDEX "MilestoneFundingEvent_fundingId_createdAt_idx" ON "MilestoneFundingEvent"("fundingId", "createdAt");

-- CreateIndex
CREATE INDEX "ProviderEvent_status_receivedAt_idx" ON "ProviderEvent"("status", "receivedAt");

-- CreateIndex
CREATE INDEX "ProviderEvent_reference_idx" ON "ProviderEvent"("reference");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderEvent_provider_eventId_key" ON "ProviderEvent"("provider", "eventId");

-- CreateIndex
CREATE INDEX "ReconciliationRun_scope_startedAt_idx" ON "ReconciliationRun"("scope", "startedAt");

-- CreateIndex
CREATE INDEX "ReconciliationItem_runId_idx" ON "ReconciliationItem"("runId");

-- CreateIndex
CREATE INDEX "ReconciliationItem_kind_createdAt_idx" ON "ReconciliationItem"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "FinancialVerification_status_idx" ON "FinancialVerification"("status");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialVerification_userId_kind_key" ON "FinancialVerification"("userId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialVerification_organisationId_kind_key" ON "FinancialVerification"("organisationId", "kind");

-- AddForeignKey
ALTER TABLE "MilestoneFunding" ADD CONSTRAINT "MilestoneFunding_milestoneId_fkey" FOREIGN KEY ("milestoneId") REFERENCES "Milestone"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MilestoneFunding" ADD CONSTRAINT "MilestoneFunding_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MilestoneFunding" ADD CONSTRAINT "MilestoneFunding_recipientUserId_fkey" FOREIGN KEY ("recipientUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MilestoneFundingEvent" ADD CONSTRAINT "MilestoneFundingEvent_fundingId_fkey" FOREIGN KEY ("fundingId") REFERENCES "MilestoneFunding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReconciliationItem" ADD CONSTRAINT "ReconciliationItem_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ReconciliationRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialVerification" ADD CONSTRAINT "FinancialVerification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialVerification" ADD CONSTRAINT "FinancialVerification_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Integrity rules the schema language cannot express.
ALTER TABLE "FinancialVerification" ADD CONSTRAINT "FinancialVerification_one_subject" CHECK (("userId" IS NULL) <> ("organisationId" IS NULL));
ALTER TABLE "MilestoneFunding" ADD CONSTRAINT "MilestoneFunding_amounts_non_negative" CHECK (
  "milestoneAmountMinor" > 0 AND "platformFeeMinor" >= 0 AND "vatMinor" >= 0 AND "businessChargesMinor" >= 0
  AND "totalDueMinor" = "milestoneAmountMinor" + "platformFeeMinor" + "vatMinor" + "businessChargesMinor"
  AND "fundedMinor" >= 0 AND "releasedMinor" >= 0 AND "refundedMinor" >= 0
  AND "releasedMinor" + "refundedMinor" <= "milestoneAmountMinor"
  AND "feeRecognisedMinor" >= 0 AND "feeReversedMinor" >= 0
  AND "feeRecognisedMinor" + "feeReversedMinor" <= "platformFeeMinor"
);

-- Exact minor units for existing whole-unit amounts. Every supported fiat currency has two
-- decimals, so amount x 100 is exact (no rounding). Rows in any other currency are left NULL
-- and reported by the reconciliation check instead of being guessed.
UPDATE "AgreementVersion" SET "amountMinor" = "amount"::bigint * 100 WHERE "amountMinor" IS NULL AND "currency" IN ('NGN', 'USD', 'GBP', 'EUR');
UPDATE "Milestone" SET "amountMinor" = "amount"::bigint * 100 WHERE "amountMinor" IS NULL AND "currency" IN ('NGN', 'USD', 'GBP', 'EUR');
UPDATE "CompensationObligation" SET "amountMinor" = "amount"::bigint * 100 WHERE "amountMinor" IS NULL AND "currency" IN ('NGN', 'USD', 'GBP', 'EUR');
UPDATE "MilestoneSettlementProposal" SET "amountMinor" = "amount"::bigint * 100 WHERE "amountMinor" IS NULL AND "currency" IN ('NGN', 'USD', 'GBP', 'EUR');

-- Keep "amountMinor" in step while code still writes the whole-unit "amount" (dual-write by
-- trigger, so no existing write path can leave the exact column stale).
CREATE OR REPLACE FUNCTION "kintovo_sync_amount_minor"() RETURNS trigger AS $$
BEGIN
  IF NEW."currency" IN ('NGN', 'USD', 'GBP', 'EUR') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW."amountMinor" IS NULL THEN NEW."amountMinor" := NEW."amount"::bigint * 100; END IF;
    ELSIF NEW."amount" IS DISTINCT FROM OLD."amount" AND NEW."amountMinor" IS NOT DISTINCT FROM OLD."amountMinor" THEN
      NEW."amountMinor" := NEW."amount"::bigint * 100;
    END IF;
  END IF;
  RETURN NEW;
END
$$ LANGUAGE plpgsql;

CREATE TRIGGER "AgreementVersion_amount_minor" BEFORE INSERT OR UPDATE ON "AgreementVersion" FOR EACH ROW EXECUTE FUNCTION "kintovo_sync_amount_minor"();
CREATE TRIGGER "Milestone_amount_minor" BEFORE INSERT OR UPDATE ON "Milestone" FOR EACH ROW EXECUTE FUNCTION "kintovo_sync_amount_minor"();
CREATE TRIGGER "CompensationObligation_amount_minor" BEFORE INSERT OR UPDATE ON "CompensationObligation" FOR EACH ROW EXECUTE FUNCTION "kintovo_sync_amount_minor"();
CREATE TRIGGER "MilestoneSettlementProposal_amount_minor" BEFORE INSERT OR UPDATE ON "MilestoneSettlementProposal" FOR EACH ROW EXECUTE FUNCTION "kintovo_sync_amount_minor"();
