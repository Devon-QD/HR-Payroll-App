-- Per-assignment reporting override (same position title, different supervisors).
-- Null means fall back to Position.reportsToPositionId.

ALTER TABLE "hr"."employee_assignments"
ADD COLUMN "reportsToPositionId" TEXT;

-- CreateIndex
CREATE INDEX "employee_assignments_reportsToPositionId_idx"
ON "hr"."employee_assignments"("reportsToPositionId");

-- AddForeignKey
ALTER TABLE "hr"."employee_assignments"
ADD CONSTRAINT "employee_assignments_reportsToPositionId_fkey"
FOREIGN KEY ("reportsToPositionId") REFERENCES "hr"."positions"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
