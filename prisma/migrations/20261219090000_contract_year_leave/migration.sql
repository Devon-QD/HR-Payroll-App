-- Contract-year leave cycles. Additive only: a new enum value and two new
-- nullable columns. No existing row is changed. A balance row is marked
-- superseded only by the separately approved conversion script, never by
-- this migration; superseded rows stay as history.

-- AlterEnum
ALTER TYPE "hr"."LeaveYearBasis" ADD VALUE IF NOT EXISTS 'CONTRACT_YEAR';

-- AlterTable
ALTER TABLE "hr"."employee_leave_balances" ADD COLUMN     "supersededAt" TIMESTAMP(3),
ADD COLUMN     "supersededReason" TEXT;
