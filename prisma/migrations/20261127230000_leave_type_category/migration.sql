-- CreateEnum
CREATE TYPE "hr"."LeaveTypeCategory" AS ENUM ('VACATION', 'SICK', 'PERSONAL', 'OTHER');

-- AlterTable
ALTER TABLE "hr"."leave_types"
ADD COLUMN "category" "hr"."LeaveTypeCategory" NOT NULL DEFAULT 'OTHER';

-- Backfill from code/name heuristics (same as inferLeaveTypeCategory / categorizeLeaveType)
UPDATE "hr"."leave_types"
SET "category" = CASE
  WHEN upper("code" || ' ' || "name") ~ '(VACATION|ANNUAL|HOLIDAY)'
    OR upper("code" || ' ' || "name") ~ '\mAL\M'
    THEN 'VACATION'::"hr"."LeaveTypeCategory"
  WHEN upper("code" || ' ' || "name") ~ '(SICK|MEDICAL|ILLNESS)'
    THEN 'SICK'::"hr"."LeaveTypeCategory"
  WHEN upper("code" || ' ' || "name") ~ '(PERSONAL|COMPASSIONATE|BEREAVEMENT|FAMILY|UNPAID|SPECIAL)'
    THEN 'PERSONAL'::"hr"."LeaveTypeCategory"
  ELSE 'OTHER'::"hr"."LeaveTypeCategory"
END;
