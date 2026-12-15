-- Pay rules as settings: a contract can pay no overtime, and a person can be
-- left out of the minimum wage check (with a reason). Additive; existing rows
-- keep today's behaviour.
ALTER TABLE "hr"."employment_contracts" ADD COLUMN "overtimePaid" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "payroll"."payroll_profiles" ADD COLUMN "minimumWageExempt" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "payroll"."payroll_profiles" ADD COLUMN "minimumWageExemptReason" TEXT;
