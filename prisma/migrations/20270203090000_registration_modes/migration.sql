-- Registration modes: how someone was added, HR's word on their onboarding,
-- earlier times they worked here, unsent entries, and import batches.
--
-- Additive. No row is written or changed: people already on file get no
-- registration row and read as "Not assessed".

-- AlterEnum
ALTER TYPE "core"."RecordDraftStatus" ADD VALUE 'DRAFT';

-- AlterTable
ALTER TABLE "core"."record_drafts" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "batchName" TEXT;

-- CreateTable
CREATE TABLE "hr"."employee_registrations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "method" TEXT,
    "enteredByUserId" TEXT,
    "approvedByUserId" TEXT,
    "standing" TEXT,
    "standingNote" TEXT,
    "standingByUserId" TEXT,
    "standingAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_registrations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employee_previous_periods" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "leftAs" "hr"."EmploymentStatus" NOT NULL,
    "employmentType" "hr"."EmploymentType" NOT NULL,
    "jobTitle" TEXT,
    "departmentName" TEXT,
    "recordedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_previous_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_registrations_employeeId_key" ON "hr"."employee_registrations"("employeeId");

-- CreateIndex
CREATE INDEX "employee_registrations_organizationId_standing_idx" ON "hr"."employee_registrations"("organizationId", "standing");

-- CreateIndex
CREATE INDEX "employee_previous_periods_organizationId_idx" ON "hr"."employee_previous_periods"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_previous_periods_employeeId_startDate_key" ON "hr"."employee_previous_periods"("employeeId", "startDate");

-- CreateIndex
CREATE INDEX "record_drafts_batchId_idx" ON "core"."record_drafts"("batchId");

-- AddForeignKey
ALTER TABLE "hr"."employee_registrations" ADD CONSTRAINT "employee_registrations_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employee_previous_periods" ADD CONSTRAINT "employee_previous_periods_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

