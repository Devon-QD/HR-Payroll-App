-- Leave Policy Studio, step 5: contract continuity.
-- Additive only: one setting that is "no" for every leave type, and one empty
-- table. No balance, contract, hire date or existing setting changes.

-- AlterTable
ALTER TABLE "hr"."leave_types" ADD COLUMN "carryIntoRenewal" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "hr"."employee_recognised_service" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "serviceFrom" DATE NOT NULL,
    "hireDate" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "authority" TEXT NOT NULL,
    "recordedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedByUserId" TEXT,

    CONSTRAINT "employee_recognised_service_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "employee_recognised_service_earlier" CHECK ("serviceFrom" < "hireDate")
);

-- One in force for each person; earlier ones stay as history.
CREATE UNIQUE INDEX "employee_recognised_service_one_in_force" ON "hr"."employee_recognised_service"("employeeId") WHERE "endedAt" IS NULL;

-- CreateIndex
CREATE INDEX "employee_recognised_service_organizationId_idx" ON "hr"."employee_recognised_service"("organizationId");
CREATE INDEX "employee_recognised_service_employeeId_createdAt_idx" ON "hr"."employee_recognised_service"("employeeId", "createdAt");

-- AddForeignKey
ALTER TABLE "hr"."employee_recognised_service" ADD CONSTRAINT "employee_recognised_service_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
