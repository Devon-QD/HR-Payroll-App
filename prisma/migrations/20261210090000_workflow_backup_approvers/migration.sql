-- Per-person backup approvers (approval path on the Organization page).
--
-- ADDITIVE ONLY, under the no-overwrite rule: one new table. No existing
-- table is altered and no existing row is inserted, updated or deleted.

-- CreateTable
CREATE TABLE "core"."workflow_backup_approvers" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subjectEmployeeId" TEXT NOT NULL,
    "backupUserId" TEXT NOT NULL,
    "workflowKey" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,

    CONSTRAINT "workflow_backup_approvers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workflow_backup_approvers_organizationId_subjectEmployeeId_idx" ON "core"."workflow_backup_approvers"("organizationId", "subjectEmployeeId");

-- CreateIndex
CREATE INDEX "workflow_backup_approvers_backupUserId_idx" ON "core"."workflow_backup_approvers"("backupUserId");

-- AddForeignKey
ALTER TABLE "core"."workflow_backup_approvers" ADD CONSTRAINT "workflow_backup_approvers_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
