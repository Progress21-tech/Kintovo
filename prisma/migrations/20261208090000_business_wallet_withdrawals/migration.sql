-- AlterTable
ALTER TABLE "PagaBankDestination" ADD COLUMN     "organisationId" TEXT;

-- AlterTable
ALTER TABLE "WithdrawalRequest" ADD COLUMN     "organisationId" TEXT;

-- CreateIndex
CREATE INDEX "PagaBankDestination_organisationId_isDefault_idx" ON "PagaBankDestination"("organisationId", "isDefault");

-- CreateIndex
CREATE INDEX "WithdrawalRequest_organisationId_status_idx" ON "WithdrawalRequest"("organisationId", "status");

-- AddForeignKey
ALTER TABLE "WithdrawalRequest" ADD CONSTRAINT "WithdrawalRequest_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagaBankDestination" ADD CONSTRAINT "PagaBankDestination_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "Organisation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

