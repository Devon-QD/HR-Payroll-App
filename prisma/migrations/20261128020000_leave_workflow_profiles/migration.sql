-- Named leave workflow profiles (per-employee / position defaults).
CREATE TABLE "hr"."leave_workflow_profiles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "categoryPipelines" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_workflow_profiles_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "leave_workflow_profiles_organizationId_name_key"
ON "hr"."leave_workflow_profiles"("organizationId", "name");

CREATE INDEX "leave_workflow_profiles_organizationId_isActive_idx"
ON "hr"."leave_workflow_profiles"("organizationId", "isActive");

ALTER TABLE "hr"."leave_workflow_profiles"
ADD CONSTRAINT "leave_workflow_profiles_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "hr"."employees"
ADD COLUMN "leaveWorkflowProfileId" TEXT;

CREATE INDEX "employees_leaveWorkflowProfileId_idx"
ON "hr"."employees"("leaveWorkflowProfileId");

ALTER TABLE "hr"."employees"
ADD CONSTRAINT "employees_leaveWorkflowProfileId_fkey"
FOREIGN KEY ("leaveWorkflowProfileId") REFERENCES "hr"."leave_workflow_profiles"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "hr"."positions"
ADD COLUMN "defaultLeaveWorkflowProfileId" TEXT;

CREATE INDEX "positions_defaultLeaveWorkflowProfileId_idx"
ON "hr"."positions"("defaultLeaveWorkflowProfileId");

ALTER TABLE "hr"."positions"
ADD CONSTRAINT "positions_defaultLeaveWorkflowProfileId_fkey"
FOREIGN KEY ("defaultLeaveWorkflowProfileId") REFERENCES "hr"."leave_workflow_profiles"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
