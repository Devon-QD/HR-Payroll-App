-- Employee change requests (self-service profile and bank changes).
--
-- ADDITIVE ONLY, under the no-overwrite rule: two new enums and one new
-- table. No existing table is altered and no existing row is inserted,
-- updated or deleted. Approving a request later changes only the fields
-- the employee asked to change, through the app, with an audit entry.

-- CreateEnum
CREATE TYPE "hr"."EmployeeChangeRequestKind" AS ENUM ('PERSONAL', 'BANK');

-- CreateEnum
CREATE TYPE "hr"."EmployeeChangeRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "hr"."employee_change_requests" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" "hr"."EmployeeChangeRequestKind" NOT NULL,
    "status" "hr"."EmployeeChangeRequestStatus" NOT NULL DEFAULT 'PENDING',
    "changes" JSONB NOT NULL,
    "previousValues" JSONB,
    "note" TEXT,
    "requestedByUserId" TEXT NOT NULL,
    "availableFrom" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_change_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_change_requests_organizationId_status_kind_idx" ON "hr"."employee_change_requests"("organizationId", "status", "kind");

-- CreateIndex
CREATE INDEX "employee_change_requests_employeeId_status_idx" ON "hr"."employee_change_requests"("employeeId", "status");
