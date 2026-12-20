-- Extended sick leave, step 3: sick leave cases, and the part of a sick
-- request past the ordinary balance. Additive only: two new tables, new
-- nullable columns; every existing row keeps null (as before).
-- CreateEnum
CREATE TYPE "hr"."LeaveDayPortion" AS ENUM ('ORDINARY', 'EXTENDED');

-- CreateEnum
CREATE TYPE "hr"."SickCaseStatus" AS ENUM ('OPEN', 'UNDER_REVIEW', 'CLOSED');

-- CreateEnum
CREATE TYPE "hr"."SickCaseEventKind" AS ENUM ('OPENED', 'JOINED', 'LEFT', 'CLOSED', 'REOPENED', 'POLICY_MOVED');

-- AlterTable
ALTER TABLE "hr"."leave_requests" ADD COLUMN     "extendedFrom" DATE,
ADD COLUMN     "extendedQuantity" DECIMAL(7,2),
ADD COLUMN     "sickCaseId" TEXT;

-- AlterTable
ALTER TABLE "hr"."leave_request_days" ADD COLUMN     "portion" "hr"."LeaveDayPortion";

-- CreateTable
CREATE TABLE "hr"."sick_cases" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "caseNumber" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "status" "hr"."SickCaseStatus" NOT NULL DEFAULT 'OPEN',
    "firstDay" DATE NOT NULL,
    "openedByUserId" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedByUserId" TEXT,
    "closeReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sick_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sick_case_events" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "kind" "hr"."SickCaseEventKind" NOT NULL,
    "leaveRequestId" TEXT,
    "note" TEXT,
    "byUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sick_case_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sick_cases_employeeId_status_idx" ON "hr"."sick_cases"("employeeId", "status");

-- CreateIndex
CREATE INDEX "sick_cases_policyVersionId_idx" ON "hr"."sick_cases"("policyVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "sick_cases_organizationId_caseNumber_key" ON "hr"."sick_cases"("organizationId", "caseNumber");

-- CreateIndex
CREATE INDEX "sick_case_events_caseId_createdAt_idx" ON "hr"."sick_case_events"("caseId", "createdAt");

-- CreateIndex
CREATE INDEX "sick_case_events_leaveRequestId_idx" ON "hr"."sick_case_events"("leaveRequestId");

-- CreateIndex
CREATE INDEX "leave_requests_sickCaseId_idx" ON "hr"."leave_requests"("sickCaseId");

-- AddForeignKey
ALTER TABLE "hr"."leave_requests" ADD CONSTRAINT "leave_requests_sickCaseId_fkey" FOREIGN KEY ("sickCaseId") REFERENCES "hr"."sick_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_cases" ADD CONSTRAINT "sick_cases_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_cases" ADD CONSTRAINT "sick_cases_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_cases" ADD CONSTRAINT "sick_cases_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "hr"."sick_policy_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_events" ADD CONSTRAINT "sick_case_events_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "hr"."sick_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_events" ADD CONSTRAINT "sick_case_events_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "hr"."leave_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- The extended part is never negative and never more than the whole request.
ALTER TABLE "hr"."leave_requests" ADD CONSTRAINT "leave_requests_extended_quantity_check"
  CHECK ("extendedQuantity" IS NULL OR ("extendedQuantity" >= 0 AND "extendedQuantity" <= "requestedQuantity"));
