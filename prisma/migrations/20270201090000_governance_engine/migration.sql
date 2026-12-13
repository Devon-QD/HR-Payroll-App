-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "core"."WorkflowStepAction" ADD VALUE 'RECOMMEND';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE 'REVIEW';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE 'VERIFY';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE 'CERTIFY';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE 'CONSULT';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE 'PROCESS';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE 'NOTIFY';

-- AlterEnum
ALTER TYPE "core"."WorkflowAssigneeRule" ADD VALUE 'STAGE_SELECTOR';

-- AlterEnum
ALTER TYPE "core"."WorkflowRouteSource" ADD VALUE 'STAGE_SELECTOR';

-- AlterEnum
ALTER TYPE "core"."WorkflowInstanceStatus" ADD VALUE 'HELD';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "core"."WorkflowTaskStatus" ADD VALUE 'COMPLETED';
ALTER TYPE "core"."WorkflowTaskStatus" ADD VALUE 'HELD';

-- DropIndex
DROP INDEX "hr"."positions_departmentId_title_key";

-- AlterTable
ALTER TABLE "hr"."positions" ADD COLUMN     "jobClassificationId" TEXT,
ADD COLUMN     "locationId" TEXT;

-- AlterTable
ALTER TABLE "hr"."employee_assignments" ADD COLUMN     "isSecondary" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "core"."workflow_definitions" ADD COLUMN     "graph" JSONB,
ADD COLUMN     "templateVersion" INTEGER;

-- AlterTable
ALTER TABLE "core"."workflow_instances" ADD COLUMN     "contextSnapshot" JSONB,
ADD COLUMN     "engineVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "outcome" TEXT,
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "core"."workflow_tasks" ADD COLUMN     "authorityReference" TEXT,
ADD COLUMN     "capacity" TEXT,
ADD COLUMN     "explanation" JSONB,
ADD COLUMN     "round" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "stageKey" TEXT;

-- AlterTable
ALTER TABLE "core"."workflow_delegations" ADD COLUMN     "actions" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "allowSubdelegation" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "authorisedByUserId" TEXT,
ADD COLUMN     "documentReference" TEXT,
ADD COLUMN     "leaveRequestId" TEXT,
ADD COLUMN     "maxAmount" DECIMAL(14,2),
ADD COLUMN     "maxDays" DECIMAL(9,2),
ADD COLUMN     "parentDelegationId" TEXT,
ADD COLUMN     "reference" TEXT,
ADD COLUMN     "requestTypes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "revokeReason" TEXT,
ADD COLUMN     "scopeId" TEXT,
ADD COLUMN     "scopeType" TEXT,
ADD COLUMN     "sourceAuthorityId" TEXT;

-- CreateTable
CREATE TABLE "hr"."job_classifications" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "grade" TEXT,
    "managementLevel" INTEGER,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_classifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."relationship_types" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parentCode" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "relationship_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."governance_rules" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "contextCode" TEXT NOT NULL,
    "scopeType" TEXT NOT NULL,
    "scopeId" TEXT,
    "targetPositionId" TEXT,
    "targetUserId" TEXT,
    "templateId" TEXT,
    "isMandatory" BOOLEAN NOT NULL DEFAULT false,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "reason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endedByUserId" TEXT,

    CONSTRAINT "governance_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."signing_authorities" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "holderType" TEXT NOT NULL,
    "holderId" TEXT NOT NULL,
    "actions" TEXT[],
    "requestTypes" TEXT[],
    "scopeType" TEXT NOT NULL DEFAULT 'ORGANIZATION',
    "scopeId" TEXT,
    "maxDays" DECIMAL(9,2),
    "maxAmount" DECIMAL(14,2),
    "canDelegate" BOOLEAN NOT NULL DEFAULT false,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "reason" TEXT,
    "grantedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,
    "revokeReason" TEXT,

    CONSTRAINT "signing_authorities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."authority_groups" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "authority_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."authority_group_members" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "positionId" TEXT,
    "userId" TEXT,
    "isChair" BOOLEAN NOT NULL DEFAULT false,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "authority_group_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."authority_coverage_requirements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "officerUserId" TEXT NOT NULL,
    "officerEmployeeId" TEXT,
    "leaveRequestId" TEXT,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "assessment" JSONB NOT NULL,
    "recommendedUserId" TEXT,
    "requestedUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "resolvedByUserId" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "authority_coverage_requirements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_templates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "family" TEXT NOT NULL,
    "definitionId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_decisions" (
    "id" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "stageKey" TEXT NOT NULL,
    "stageName" TEXT NOT NULL,
    "stageAction" TEXT NOT NULL,
    "decision" TEXT NOT NULL,
    "comment" TEXT,
    "actorUserId" TEXT NOT NULL,
    "actorName" TEXT NOT NULL,
    "actorPositionId" TEXT,
    "actorPositionTitle" TEXT,
    "capacity" TEXT NOT NULL,
    "onBehalfOfUserId" TEXT,
    "onBehalfOfName" TEXT,
    "onBehalfOfPosition" TEXT,
    "authorityReference" TEXT,
    "authorityScope" TEXT,
    "substitutionReason" TEXT,
    "workflowName" TEXT NOT NULL,
    "workflowVersion" INTEGER,
    "statement" TEXT NOT NULL,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."governance_outbox" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "governance_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "job_classifications_organizationId_code_key" ON "hr"."job_classifications"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "relationship_types_organizationId_code_key" ON "core"."relationship_types"("organizationId", "code");

-- CreateIndex
CREATE INDEX "governance_rules_organizationId_kind_contextCode_endedAt_idx" ON "core"."governance_rules"("organizationId", "kind", "contextCode", "endedAt");

-- CreateIndex
CREATE INDEX "governance_rules_organizationId_scopeType_scopeId_idx" ON "core"."governance_rules"("organizationId", "scopeType", "scopeId");

-- CreateIndex
CREATE INDEX "governance_rules_targetPositionId_idx" ON "core"."governance_rules"("targetPositionId");

-- CreateIndex
CREATE INDEX "governance_rules_targetUserId_idx" ON "core"."governance_rules"("targetUserId");

-- CreateIndex
CREATE INDEX "signing_authorities_organizationId_revokedAt_idx" ON "core"."signing_authorities"("organizationId", "revokedAt");

-- CreateIndex
CREATE INDEX "signing_authorities_holderType_holderId_idx" ON "core"."signing_authorities"("holderType", "holderId");

-- CreateIndex
CREATE UNIQUE INDEX "signing_authorities_organizationId_reference_key" ON "core"."signing_authorities"("organizationId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "authority_groups_organizationId_code_key" ON "core"."authority_groups"("organizationId", "code");

-- CreateIndex
CREATE INDEX "authority_group_members_groupId_endedAt_idx" ON "core"."authority_group_members"("groupId", "endedAt");

-- CreateIndex
CREATE INDEX "authority_coverage_requirements_organizationId_status_start_idx" ON "core"."authority_coverage_requirements"("organizationId", "status", "startsOn");

-- CreateIndex
CREATE INDEX "authority_coverage_requirements_officerUserId_idx" ON "core"."authority_coverage_requirements"("officerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "authority_coverage_requirements_leaveRequestId_key" ON "core"."authority_coverage_requirements"("leaveRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_templates_organizationId_name_key" ON "core"."workflow_templates"("organizationId", "name");

-- CreateIndex
CREATE INDEX "workflow_decisions_instanceId_decidedAt_idx" ON "core"."workflow_decisions"("instanceId", "decidedAt");

-- CreateIndex
CREATE INDEX "workflow_decisions_actorUserId_decidedAt_idx" ON "core"."workflow_decisions"("actorUserId", "decidedAt");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_decisions_taskId_key" ON "core"."workflow_decisions"("taskId");

-- CreateIndex
CREATE UNIQUE INDEX "governance_outbox_eventKey_key" ON "core"."governance_outbox"("eventKey");

-- CreateIndex
CREATE INDEX "governance_outbox_deliveredAt_failedAt_nextAttemptAt_idx" ON "core"."governance_outbox"("deliveredAt", "failedAt", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "positions_departmentId_title_idx" ON "hr"."positions"("departmentId", "title");

-- CreateIndex
CREATE INDEX "positions_jobClassificationId_idx" ON "hr"."positions"("jobClassificationId");

-- CreateIndex
CREATE INDEX "positions_locationId_idx" ON "hr"."positions"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "positions_departmentId_code_key" ON "hr"."positions"("departmentId", "code");

-- CreateIndex
CREATE INDEX "employee_assignments_isSecondary_employeeId_idx" ON "hr"."employee_assignments"("isSecondary", "employeeId");

-- CreateIndex
CREATE INDEX "workflow_instances_engineVersion_status_idx" ON "core"."workflow_instances"("engineVersion", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_instanceId_stageKey_idx" ON "core"."workflow_tasks"("instanceId", "stageKey");

-- CreateIndex
CREATE INDEX "workflow_delegations_leaveRequestId_idx" ON "core"."workflow_delegations"("leaveRequestId");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_delegations_organizationId_reference_key" ON "core"."workflow_delegations"("organizationId", "reference");

-- AddForeignKey
ALTER TABLE "hr"."positions" ADD CONSTRAINT "positions_jobClassificationId_fkey" FOREIGN KEY ("jobClassificationId") REFERENCES "hr"."job_classifications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."positions" ADD CONSTRAINT "positions_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_delegations" ADD CONSTRAINT "workflow_delegations_sourceAuthorityId_fkey" FOREIGN KEY ("sourceAuthorityId") REFERENCES "core"."signing_authorities"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."job_classifications" ADD CONSTRAINT "job_classifications_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."relationship_types" ADD CONSTRAINT "relationship_types_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."governance_rules" ADD CONSTRAINT "governance_rules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."governance_rules" ADD CONSTRAINT "governance_rules_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "core"."workflow_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."signing_authorities" ADD CONSTRAINT "signing_authorities_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."authority_groups" ADD CONSTRAINT "authority_groups_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."authority_group_members" ADD CONSTRAINT "authority_group_members_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "core"."authority_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."authority_coverage_requirements" ADD CONSTRAINT "authority_coverage_requirements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_templates" ADD CONSTRAINT "workflow_templates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_decisions" ADD CONSTRAINT "workflow_decisions_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "core"."workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_decisions" ADD CONSTRAINT "workflow_decisions_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "core"."workflow_tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."governance_outbox" ADD CONSTRAINT "governance_outbox_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Hand-written from here --------------------------------------------------

-- A relationship rule names exactly one officer; a workflow rule a template.
ALTER TABLE "core"."governance_rules" ADD CONSTRAINT "governance_rules_target_check" CHECK (
  ("kind" = 'RELATIONSHIP' AND "templateId" IS NULL AND num_nonnulls("targetPositionId", "targetUserId") = 1)
  OR ("kind" = 'WORKFLOW' AND "templateId" IS NOT NULL AND num_nonnulls("targetPositionId", "targetUserId") = 0)
);
ALTER TABLE "core"."governance_rules" ADD CONSTRAINT "governance_rules_scope_check" CHECK (
  ("scopeType" = 'ORGANIZATION') = ("scopeId" IS NULL)
);
ALTER TABLE "core"."governance_rules" ADD CONSTRAINT "governance_rules_dates_check" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
ALTER TABLE "core"."authority_group_members" ADD CONSTRAINT "authority_group_members_one_holder_check" CHECK (num_nonnulls("positionId", "userId") = 1);
ALTER TABLE "core"."signing_authorities" ADD CONSTRAINT "signing_authorities_dates_check" CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
ALTER TABLE "core"."workflow_delegations" ADD CONSTRAINT "workflow_delegations_not_self_check" CHECK ("fromUserId" <> "toUserId") NOT VALID;
-- An extra seat is never the current one.
ALTER TABLE "hr"."employee_assignments" ADD CONSTRAINT "employee_assignments_secondary_check" CHECK (NOT ("isSecondary" AND "isCurrent"));

-- Signatures are append-only. Deleting a whole request still removes them.
CREATE FUNCTION "core"."workflow_decisions_no_update"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Workflow decisions cannot be changed';
END $$;
CREATE TRIGGER "workflow_decisions_no_update" BEFORE UPDATE ON "core"."workflow_decisions"
  FOR EACH ROW EXECUTE FUNCTION "core"."workflow_decisions_no_update"();
