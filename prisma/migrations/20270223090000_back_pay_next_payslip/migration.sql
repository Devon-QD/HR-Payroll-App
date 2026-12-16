-- Back pay taxed when paid (v0.162.0): a month settled on the next regular
-- payslip keeps the amount, its taxed part and the run that paid it.
ALTER TABLE "payroll"."back_pay_decisions" ADD COLUMN "taxableAmount" DECIMAL(14,2);
ALTER TABLE "payroll"."back_pay_decisions" ADD COLUMN "paidPayRunId" TEXT;
ALTER TABLE "payroll"."back_pay_decisions" ADD COLUMN "paidAt" TIMESTAMP(3);
