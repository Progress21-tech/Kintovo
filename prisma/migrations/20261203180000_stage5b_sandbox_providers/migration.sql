-- Stage 5B (sandbox only): Paystack collections for the pay-after-approval model, Prembly KYC/KYB
-- checks, payout accounts and provider call audit. Expand-only: new types, tables and nullable or
-- defaulted columns; nothing is dropped, renamed or retyped.

-- CreateEnum
CREATE TYPE "ProviderEnvironment" AS ENUM ('SANDBOX', 'LIVE');

-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('CREATED', 'INITIALIZED', 'PENDING', 'SUCCEEDED', 'FAILED', 'ABANDONED', 'REVERSED', 'AMOUNT_MISMATCH');

-- CreateEnum
CREATE TYPE "PaymentRefundStatus" AS ENUM ('REQUESTED', 'UNCERTAIN', 'PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'NEEDS_ATTENTION');

-- CreateEnum
CREATE TYPE "PayoutAccountStatus" AS ENUM ('PENDING', 'ACTIVE', 'REQUIRES_REVIEW', 'DISABLED');

-- CreateEnum
CREATE TYPE "VerificationCheckType" AS ENUM ('BVN', 'NIN', 'FACE_LIVENESS', 'CAC', 'BANK_ACCOUNT', 'AML_SCREENING', 'MANUAL_REVIEW');

-- CreateEnum
CREATE TYPE "VerificationCheckOutcome" AS ENUM ('PASSED', 'FAILED', 'NOT_FOUND', 'INVALID_INPUT', 'REVIEW', 'PENDING', 'UNAVAILABLE', 'RATE_LIMITED', 'INSUFFICIENT_BALANCE', 'BLOCKED');

-- AlterTable
ALTER TABLE "FinancialVerification" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "environment" "ProviderEnvironment",
ADD COLUMN     "level" TEXT;

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "id" TEXT NOT NULL,
    "fundingId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" "ProviderEnvironment" NOT NULL,
    "reference" TEXT NOT NULL,
    "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'CREATED',
    "assetCode" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "recipientMinor" BIGINT NOT NULL,
    "platformShareMinor" BIGINT NOT NULL,
    "subaccountCode" TEXT,
    "authorizationUrl" TEXT,
    "providerTransactionId" TEXT,
    "providerFeesMinor" BIGINT,
    "paidAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRefund" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "assetCode" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "status" "PaymentRefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "providerRefundId" TEXT,
    "reason" TEXT,
    "requestedById" TEXT,
    "failureReason" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutAccount" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" "ProviderEnvironment" NOT NULL,
    "bankCode" TEXT NOT NULL,
    "accountLast4" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "nameMatched" BOOLEAN NOT NULL,
    "subaccountCode" TEXT,
    "status" "PayoutAccountStatus" NOT NULL DEFAULT 'PENDING',
    "verifiedAt" TIMESTAMP(3),
    "disabledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayoutAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinancialVerificationCheck" (
    "id" TEXT NOT NULL,
    "verificationId" TEXT NOT NULL,
    "checkType" "VerificationCheckType" NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" "ProviderEnvironment",
    "requestKey" TEXT,
    "providerReference" TEXT,
    "outcome" "VerificationCheckOutcome" NOT NULL,
    "reasonCode" TEXT,
    "riskLevel" TEXT,
    "confidence" INTEGER,
    "reviewedById" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinancialVerificationCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderCallLog" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" "ProviderEnvironment" NOT NULL,
    "operation" TEXT NOT NULL,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "reference" TEXT,
    "httpStatus" INTEGER,
    "outcome" TEXT NOT NULL,
    "errorCode" TEXT,
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderCallLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_reference_key" ON "PaymentAttempt"("reference");

-- CreateIndex
CREATE INDEX "PaymentAttempt_fundingId_idx" ON "PaymentAttempt"("fundingId");

-- CreateIndex
CREATE INDEX "PaymentAttempt_status_updatedAt_idx" ON "PaymentAttempt"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_idempotencyKey_key" ON "PaymentRefund"("idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentRefund_providerRefundId_key" ON "PaymentRefund"("providerRefundId");

-- CreateIndex
CREATE INDEX "PaymentRefund_attemptId_idx" ON "PaymentRefund"("attemptId");

-- CreateIndex
CREATE INDEX "PaymentRefund_status_updatedAt_idx" ON "PaymentRefund"("status", "updatedAt");

-- CreateIndex
CREATE INDEX "PayoutAccount_userId_status_idx" ON "PayoutAccount"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PayoutAccount_provider_subaccountCode_key" ON "PayoutAccount"("provider", "subaccountCode");

-- CreateIndex
CREATE UNIQUE INDEX "FinancialVerificationCheck_requestKey_key" ON "FinancialVerificationCheck"("requestKey");

-- CreateIndex
CREATE INDEX "FinancialVerificationCheck_verificationId_createdAt_idx" ON "FinancialVerificationCheck"("verificationId", "createdAt");

-- CreateIndex
CREATE INDEX "ProviderCallLog_provider_createdAt_idx" ON "ProviderCallLog"("provider", "createdAt");

-- CreateIndex
CREATE INDEX "ProviderCallLog_reference_idx" ON "ProviderCallLog"("reference");

-- AddForeignKey
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_fundingId_fkey" FOREIGN KEY ("fundingId") REFERENCES "MilestoneFunding"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutAccount" ADD CONSTRAINT "PayoutAccount_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinancialVerificationCheck" ADD CONSTRAINT "FinancialVerificationCheck_verificationId_fkey" FOREIGN KEY ("verificationId") REFERENCES "FinancialVerification"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Integrity checks (money in exact minor units; never negative; the split always adds up).
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_amounts_check"
  CHECK ("amountMinor" > 0 AND "recipientMinor" > 0 AND "platformShareMinor" >= 0 AND "recipientMinor" + "platformShareMinor" = "amountMinor" AND ("providerFeesMinor" IS NULL OR "providerFeesMinor" >= 0));
ALTER TABLE "PaymentRefund" ADD CONSTRAINT "PaymentRefund_amount_check" CHECK ("amountMinor" > 0);
ALTER TABLE "PayoutAccount" ADD CONSTRAINT "PayoutAccount_last4_check" CHECK ("accountLast4" ~ '^[0-9]{4}$');
ALTER TABLE "FinancialVerificationCheck" ADD CONSTRAINT "FinancialVerificationCheck_confidence_check" CHECK ("confidence" IS NULL OR ("confidence" >= 0 AND "confidence" <= 100));
