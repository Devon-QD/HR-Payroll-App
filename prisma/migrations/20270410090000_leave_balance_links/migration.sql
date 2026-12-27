-- Leave Policy Studio, step 4: how one leave type draws on another, and
-- whether its days are counted as working or calendar days.
-- Additive only: empty columns, and one that is "no" for every leave type.
-- No balance, request or existing setting changes.

-- CreateEnum
CREATE TYPE "hr"."LeaveBalanceLink" AS ENUM ('ALSO_FROM', 'SHARED', 'WHEN_USED_UP');

-- AlterTable
ALTER TABLE "hr"."leave_types" ADD COLUMN "balanceLink" "hr"."LeaveBalanceLink",
ADD COLUMN "linkedLeaveTypeId" TEXT,
ADD COLUMN "countsCalendarDays" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "hr"."leave_requests" ADD COLUMN "linkedLeaveTypeId" TEXT,
ADD COLUMN "ownBalanceQuantity" DECIMAL(9,2);

-- A link names its leave, and never itself.
ALTER TABLE "hr"."leave_types" ADD CONSTRAINT "leave_types_balance_link" CHECK (("balanceLink" IS NULL) = ("linkedLeaveTypeId" IS NULL) AND ("linkedLeaveTypeId" IS NULL OR "linkedLeaveTypeId" <> "id"));
ALTER TABLE "hr"."leave_requests" ADD CONSTRAINT "leave_requests_own_balance_quantity" CHECK ("ownBalanceQuantity" IS NULL OR ("ownBalanceQuantity" >= 0 AND "ownBalanceQuantity" <= "requestedQuantity"));

-- CreateIndex
CREATE INDEX "leave_types_linkedLeaveTypeId_idx" ON "hr"."leave_types"("linkedLeaveTypeId");
CREATE INDEX "leave_requests_linkedLeaveTypeId_idx" ON "hr"."leave_requests"("linkedLeaveTypeId");

-- AddForeignKey
ALTER TABLE "hr"."leave_types" ADD CONSTRAINT "leave_types_linkedLeaveTypeId_fkey" FOREIGN KEY ("linkedLeaveTypeId") REFERENCES "hr"."leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr"."leave_requests" ADD CONSTRAINT "leave_requests_linkedLeaveTypeId_fkey" FOREIGN KEY ("linkedLeaveTypeId") REFERENCES "hr"."leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
