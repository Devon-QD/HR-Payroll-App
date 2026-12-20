-- Extended sick leave, step 5: what posted payslips held back for each extended sick day.
-- Additive only: one new table. No existing row is changed.

-- CreateTable
CREATE TABLE "payroll"."sick_pay_charges" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "leaveRequestId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "share" DECIMAL(6,4) NOT NULL,
    "dayValue" DECIMAL(14,2) NOT NULL,
    "payRunId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sick_pay_charges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sick_pay_charges_employeeId_day_idx" ON "payroll"."sick_pay_charges"("employeeId", "day");

-- CreateIndex
CREATE INDEX "sick_pay_charges_payRunId_idx" ON "payroll"."sick_pay_charges"("payRunId");

-- CreateIndex
CREATE UNIQUE INDEX "sick_pay_charges_leaveRequestId_day_payRunId_key" ON "payroll"."sick_pay_charges"("leaveRequestId", "day", "payRunId");

