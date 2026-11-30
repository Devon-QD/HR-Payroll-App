-- Contract anniversary leave-year rows + milestone suggestion columns.
-- Also adds LeaveRequest.vacationSliceQuantity for PERSONAL/vacation slice (read by another change).

ALTER TABLE "hr"."employment_contracts"
ADD COLUMN "leaveMilestoneCompletedYears" INTEGER,
ADD COLUMN "leaveMilestoneAdditionalDays" DECIMAL(9,2);

CREATE TABLE "hr"."employment_contract_leave_years" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "yearIndex" INTEGER NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3),
    "vacationDays" DECIMAL(9,2),
    "personalDays" DECIMAL(9,2),
    "additionalVacationDays" DECIMAL(9,2),
    "sickDays" DECIMAL(9,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_contract_leave_years_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "employment_contract_leave_years_contractId_yearIndex_key"
ON "hr"."employment_contract_leave_years"("contractId", "yearIndex");

CREATE INDEX "employment_contract_leave_years_contractId_idx"
ON "hr"."employment_contract_leave_years"("contractId");

ALTER TABLE "hr"."employment_contract_leave_years"
ADD CONSTRAINT "employment_contract_leave_years_contractId_fkey"
FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "hr"."leave_requests"
ADD COLUMN "vacationSliceQuantity" DECIMAL(9,2);
