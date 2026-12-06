-- Stage 5B audit fixes (docs/finance/26, 27). Expand-only: two enum values, one array column
-- with a default, one nullable column and an index. Nothing is dropped, renamed or retyped.

-- AlterEnum
ALTER TYPE "PaymentAttemptStatus" ADD VALUE 'DUPLICATE';

-- AlterEnum
ALTER TYPE "VerificationCheckType" ADD VALUE 'FACE_MATCH';

-- AlterTable
ALTER TABLE "FinancialVerification" ADD COLUMN     "verifiedNameTokens" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "FinancialVerificationCheck" ADD COLUMN     "identityKey" TEXT;

-- CreateIndex
CREATE INDEX "FinancialVerificationCheck_identityKey_idx" ON "FinancialVerificationCheck"("identityKey");

