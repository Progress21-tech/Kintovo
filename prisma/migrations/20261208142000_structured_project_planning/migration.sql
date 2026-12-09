-- AlterTable
ALTER TABLE "ProjectBrief" ADD COLUMN     "scopeAnswers" JSONB;

-- AlterTable
ALTER TABLE "Milestone" ADD COLUMN     "planPosition" INTEGER,
ADD COLUMN     "plannedVersionId" TEXT;

-- CreateTable
CREATE TABLE "ScopingSession" (
    "projectId" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "ScopingSession_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "PlanVersion" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "section" TEXT,
    "plan" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlanVersion_projectId_number_key" ON "PlanVersion"("projectId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "Milestone_plannedVersionId_planPosition_key" ON "Milestone"("plannedVersionId", "planPosition");

-- AddForeignKey
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_plannedVersionId_fkey" FOREIGN KEY ("plannedVersionId") REFERENCES "PlanVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScopingSession" ADD CONSTRAINT "ScopingSession_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersion" ADD CONSTRAINT "PlanVersion_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "ScopingSession"("projectId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Planning milestones remain separate from contracted delivery and payment.
ALTER TABLE "Milestone" ADD CONSTRAINT "Milestone_planning_is_non_contractual_check" CHECK (
    ("plannedVersionId" IS NULL AND "planPosition" IS NULL)
    OR ("plannedVersionId" IS NOT NULL AND "planPosition" IS NOT NULL AND "planPosition" > 0
        AND "sourceAgreementId" IS NULL AND "assignedProfileId" IS NULL
        AND "amount" = 0 AND ("amountMinor" IS NULL OR "amountMinor" = 0)
        AND "status" = 'NOT_STARTED')
);
