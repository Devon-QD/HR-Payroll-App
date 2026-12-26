-- Final pay for leavers: what payroll chose for each one, who sent it and who
-- approved it (additive: one new, empty table).
CREATE TABLE "payroll"."final_pays" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "offboardingCaseId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "loanChoices" JSONB NOT NULL DEFAULT '[]',
  "extraLines" JSONB NOT NULL DEFAULT '[]',
  "figures" JSONB,
  "sentByUserId" TEXT,
  "sentAt" TIMESTAMP(3),
  "returnedByUserId" TEXT,
  "returnedAt" TIMESTAMP(3),
  "returnedReason" TEXT,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "payRunId" TEXT,
  "payslipId" TEXT,
  "placedLineIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
  "paidAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "final_pays_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "final_pays_status_check" CHECK ("status" IN ('DRAFT', 'SENT', 'APPROVED', 'PAID'))
);

CREATE UNIQUE INDEX "final_pays_offboardingCaseId_key" ON "payroll"."final_pays"("offboardingCaseId");
CREATE INDEX "final_pays_organizationId_status_idx" ON "payroll"."final_pays"("organizationId", "status");
CREATE INDEX "final_pays_employeeId_idx" ON "payroll"."final_pays"("employeeId");
CREATE INDEX "final_pays_payRunId_idx" ON "payroll"."final_pays"("payRunId");
CREATE INDEX "final_pays_payslipId_idx" ON "payroll"."final_pays"("payslipId");

ALTER TABLE "payroll"."final_pays"
  ADD CONSTRAINT "final_pays_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "final_pays_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "final_pays_offboardingCaseId_fkey" FOREIGN KEY ("offboardingCaseId") REFERENCES "hr"."employee_offboarding_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "final_pays_payRunId_fkey" FOREIGN KEY ("payRunId") REFERENCES "payroll"."pay_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT "final_pays_payslipId_fkey" FOREIGN KEY ("payslipId") REFERENCES "payroll"."payslips"("id") ON DELETE SET NULL ON UPDATE CASCADE;
