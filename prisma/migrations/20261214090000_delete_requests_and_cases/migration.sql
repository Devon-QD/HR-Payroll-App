-- Delete help requests and cases made in error, and link a formal case to
-- the help request it came from (v0.39.0).
-- Additive only: new nullable columns and one index. No existing row is
-- changed; deleting later only sets these columns (rows are kept for audit).

-- AlterTable
ALTER TABLE "core"."help_desk_tickets" ADD COLUMN     "deleteReason" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedByUserId" TEXT;

-- AlterTable
ALTER TABLE "hr"."employee_cases" ADD COLUMN     "deleteReason" TEXT,
ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "deletedByUserId" TEXT,
ADD COLUMN     "sourceTicketId" TEXT;

-- CreateIndex
CREATE INDEX "employee_cases_sourceTicketId_idx" ON "hr"."employee_cases"("sourceTicketId");

