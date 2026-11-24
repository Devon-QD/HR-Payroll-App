-- DropForeignKey
ALTER TABLE "payroll"."ach_payment_batches" DROP CONSTRAINT "ach_payment_batches_payRunId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_annual_payroll_projections" DROP CONSTRAINT "employee_annual_payroll_projections_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_bank_accounts" DROP CONSTRAINT "employee_bank_accounts_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_gratuity_settlements" DROP CONSTRAINT "employee_gratuity_settlements_contractId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_gratuity_settlements" DROP CONSTRAINT "employee_gratuity_settlements_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_opening_ytd_balances" DROP CONSTRAINT "employee_opening_ytd_balances_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_prior_employment_ytds" DROP CONSTRAINT "employee_prior_employment_ytds_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_tax_profiles" DROP CONSTRAINT "employee_tax_profiles_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_tax_year_adjustments" DROP CONSTRAINT "employee_tax_year_adjustments_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."gratuity_accrual_entries" DROP CONSTRAINT "gratuity_accrual_entries_contractId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."gratuity_accrual_entries" DROP CONSTRAINT "gratuity_accrual_entries_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."payroll_line_items" DROP CONSTRAINT "payroll_line_items_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."payroll_line_items" DROP CONSTRAINT "payroll_line_items_payRunId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."payroll_payments" DROP CONSTRAINT "payroll_payments_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."payroll_payments" DROP CONSTRAINT "payroll_payments_payRunId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."payslips" DROP CONSTRAINT "payslips_payRunId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."payslips" DROP CONSTRAINT "payslips_payrollPeriodId_fkey";

-- AddForeignKey
ALTER TABLE "payroll"."employee_tax_profiles" ADD CONSTRAINT "employee_tax_profiles_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_prior_employment_ytds" ADD CONSTRAINT "employee_prior_employment_ytds_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_opening_ytd_balances" ADD CONSTRAINT "employee_opening_ytd_balances_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_annual_payroll_projections" ADD CONSTRAINT "employee_annual_payroll_projections_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_tax_year_adjustments" ADD CONSTRAINT "employee_tax_year_adjustments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_bank_accounts" ADD CONSTRAINT "employee_bank_accounts_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_payments" ADD CONSTRAINT "payroll_payments_payRunId_fkey" FOREIGN KEY ("payRunId") REFERENCES "payroll"."pay_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_payments" ADD CONSTRAINT "payroll_payments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."ach_payment_batches" ADD CONSTRAINT "ach_payment_batches_payRunId_fkey" FOREIGN KEY ("payRunId") REFERENCES "payroll"."pay_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_gratuity_settlements" ADD CONSTRAINT "employee_gratuity_settlements_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_gratuity_settlements" ADD CONSTRAINT "employee_gratuity_settlements_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."gratuity_accrual_entries" ADD CONSTRAINT "gratuity_accrual_entries_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."gratuity_accrual_entries" ADD CONSTRAINT "gratuity_accrual_entries_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payslips" ADD CONSTRAINT "payslips_payRunId_fkey" FOREIGN KEY ("payRunId") REFERENCES "payroll"."pay_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payslips" ADD CONSTRAINT "payslips_payrollPeriodId_fkey" FOREIGN KEY ("payrollPeriodId") REFERENCES "payroll"."payroll_periods"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_line_items" ADD CONSTRAINT "payroll_line_items_payRunId_fkey" FOREIGN KEY ("payRunId") REFERENCES "payroll"."pay_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."payroll_line_items" ADD CONSTRAINT "payroll_line_items_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

