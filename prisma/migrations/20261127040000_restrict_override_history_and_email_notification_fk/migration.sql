-- Align maker-checker payroll override history with other payroll Restrict
-- employee FKs (see 20261124103000_restrict_payroll_history_deletes).
-- Add missing EmailDelivery → Notification FK (SetNull preserves SMTP history).

-- DropForeignKey
ALTER TABLE "payroll"."employee_payroll_statutory_overrides" DROP CONSTRAINT "employee_payroll_statutory_overrides_employeeId_fkey";

-- DropForeignKey
ALTER TABLE "payroll"."employee_earning_treatment_overrides" DROP CONSTRAINT "employee_earning_treatment_overrides_employeeId_fkey";

-- AddForeignKey
ALTER TABLE "payroll"."employee_payroll_statutory_overrides" ADD CONSTRAINT "employee_payroll_statutory_overrides_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."employee_earning_treatment_overrides" ADD CONSTRAINT "employee_earning_treatment_overrides_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications"."email_deliveries" ADD CONSTRAINT "email_deliveries_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"."notifications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
