-- AlterEnum
ALTER TYPE "hr"."OffboardingCaseReason" ADD VALUE 'DEATH_IN_SERVICE';

-- AlterEnum
ALTER TYPE "assets"."AssetStatus" ADD VALUE 'AWAITING_CHECK';

-- AlterTable
ALTER TABLE "hr"."employee_offboarding_cases" ADD COLUMN     "accessClosedAt" TIMESTAMP(3),
ADD COLUMN     "accessEndsOn" DATE,
ADD COLUMN     "accessFollowsLastDay" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "accessProblem" TEXT,
ADD COLUMN     "accessSetAt" TIMESTAMP(3),
ADD COLUMN     "accessSetByUserId" TEXT,
ADD COLUMN     "noticeDate" DATE,
ADD COLUMN     "sharedWithEmployee" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "hr"."exit_asset_items" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "assetNumber" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "conditionAtStart" TEXT NOT NULL,
    "atStart" BOOLEAN NOT NULL,
    "heldSince" TIMESTAMP(3) NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "state" TEXT NOT NULL DEFAULT 'OPEN',
    "outcome" TEXT,
    "clearedAt" TIMESTAMP(3),
    "timesReopened" INTEGER NOT NULL DEFAULT 0,
    "announcedAt" TIMESTAMP(3),
    "exceptionKind" TEXT,
    "exceptionReason" TEXT,
    "exceptionByUserId" TEXT,
    "exceptionAt" TIMESTAMP(3),

    CONSTRAINT "exit_asset_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "exit_asset_items_assetId_idx" ON "hr"."exit_asset_items"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "exit_asset_items_caseId_assetId_key" ON "hr"."exit_asset_items"("caseId", "assetId");

-- CreateIndex
CREATE INDEX "employee_offboarding_cases_accessEndsOn_accessClosedAt_idx" ON "hr"."employee_offboarding_cases"("accessEndsOn", "accessClosedAt");

-- AddForeignKey
ALTER TABLE "hr"."exit_asset_items" ADD CONSTRAINT "exit_asset_items_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "hr"."employee_offboarding_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

