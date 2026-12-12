-- What was chosen when a contract ends before its end date: gratuity for the
-- time worked, or none. Empty for every existing settlement; changes no data.
ALTER TABLE "payroll"."employee_gratuity_settlements"
  ADD COLUMN IF NOT EXISTS "earlyExitGratuity" TEXT;

ALTER TABLE "payroll"."employee_gratuity_settlements"
  DROP CONSTRAINT IF EXISTS "employee_gratuity_settlements_earlyExitGratuity_check";
ALTER TABLE "payroll"."employee_gratuity_settlements"
  ADD CONSTRAINT "employee_gratuity_settlements_earlyExitGratuity_check"
  CHECK ("earlyExitGratuity" IS NULL OR "earlyExitGratuity" IN ('TIME_WORKED', 'NONE'));
