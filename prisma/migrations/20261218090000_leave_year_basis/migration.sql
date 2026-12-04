-- Leave year (calendar / anniversary / contract period) per leave type.
-- Additive only: a new enum and one new nullable column. No existing row is
-- changed; null means "follow the organisation's leave year setting", whose
-- default is the contract period (today's behaviour).

-- CreateEnum
CREATE TYPE "hr"."LeaveYearBasis" AS ENUM ('CONTRACT_PERIOD', 'CALENDAR_YEAR', 'ANNIVERSARY');

-- AlterTable
ALTER TABLE "hr"."leave_types" ADD COLUMN     "leaveYearBasis" "hr"."LeaveYearBasis";

-- Which leave year a balance cycle was cut by. Existing rows stay null
-- (= the original contract-period cycle) and are never rewritten.
ALTER TABLE "hr"."employee_leave_balances" ADD COLUMN     "leaveYearBasis" "hr"."LeaveYearBasis";
