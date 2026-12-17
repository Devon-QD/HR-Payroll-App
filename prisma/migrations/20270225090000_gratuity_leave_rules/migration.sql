-- Gratuity and leave rules (release B): choices on the dated gratuity policy
-- and on each leave type. Defaults keep today's behaviour. Additive only.
ALTER TABLE "hr"."leave_types" ADD COLUMN "chargesWeekendBetween" BOOLEAN;
ALTER TABLE "payroll"."gratuity_policies" ADD COLUMN "unpaidLeaveReducesBase" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "serviceYearsRounding" TEXT NOT NULL DEFAULT 'TWO_DECIMALS',
ADD COLUMN "earlyExitMonths" TEXT NOT NULL DEFAULT 'WITH_PART_MONTH';
