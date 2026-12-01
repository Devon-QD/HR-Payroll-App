-- Workflow (approval) engine — Phase D step 1.
--
-- ADDITIVE ONLY: new enums, new core.workflow_* tables, one new enum value
-- (hr."LeaveRequestStatus" RETURNED) and one INSERT … ON CONFLICT DO NOTHING
-- for the engine setting. No existing row is updated or deleted; existing
-- leave requests, steps, profiles and settings are left exactly as they are.
--
-- Leave keeps its current routing (authoritative). The engine computes its
-- route in shadow until `workflow.engine.leaveMode` is switched to
-- AUTHORITATIVE (default SHADOW). Reminders/escalation default OFF.

-- CreateEnum
CREATE TYPE "core"."WorkflowStepAction" AS ENUM ('APPROVE', 'ACKNOWLEDGE');

-- CreateEnum
CREATE TYPE "core"."WorkflowAssigneeRule" AS ENUM ('REPORTING_LINE', 'HIGHER_REPORTING_LINE', 'NAMED_POSITION', 'CAPABILITY_POOL');

-- CreateEnum
CREATE TYPE "core"."WorkflowRouteSource" AS ENUM ('PERSON_OVERRIDE', 'POSITION_CHAIN', 'DEPARTMENT_HEAD', 'HR_FALLBACK', 'NAMED_POSITION', 'CAPABILITY_POOL');

-- CreateEnum
CREATE TYPE "core"."WorkflowInstanceMode" AS ENUM ('SHADOW', 'AUTHORITATIVE');

-- CreateEnum
CREATE TYPE "core"."WorkflowInstanceStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'REJECTED', 'RETURNED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "core"."WorkflowTaskStatus" AS ENUM ('WAITING', 'PENDING', 'APPROVED', 'ACKNOWLEDGED', 'REJECTED', 'RETURNED', 'SKIPPED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "core"."WorkflowDelegationKind" AS ENUM ('DELEGATION', 'ALTERNATE');

-- AlterEnum
ALTER TYPE "hr"."LeaveRequestStatus" ADD VALUE 'RETURNED';

-- CreateTable
CREATE TABLE "core"."workflow_definitions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "workflowKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "kind" "core"."WorkflowStepAction" NOT NULL,
    "contentHash" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_definition_steps" (
    "id" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "action" "core"."WorkflowStepAction" NOT NULL,
    "assigneeRule" "core"."WorkflowAssigneeRule" NOT NULL,
    "positionId" TEXT,
    "capabilityCode" TEXT,
    "label" TEXT,
    "reminderAfterHours" INTEGER,
    "escalateAfterHours" INTEGER,

    CONSTRAINT "workflow_definition_steps_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_instances" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "definitionId" TEXT NOT NULL,
    "workflowKey" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subjectId" TEXT NOT NULL,
    "subjectEmployeeId" TEXT,
    "mode" "core"."WorkflowInstanceMode" NOT NULL,
    "status" "core"."WorkflowInstanceStatus" NOT NULL DEFAULT 'ACTIVE',
    "routeSnapshot" JSONB NOT NULL,
    "agreesWithLegacy" BOOLEAN,
    "comparison" JSONB,
    "resubmissionOfSubjectId" TEXT,
    "startedByUserId" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_instances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_tasks" (
    "id" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "action" "core"."WorkflowStepAction" NOT NULL,
    "assigneeRule" "core"."WorkflowAssigneeRule" NOT NULL,
    "routeSource" "core"."WorkflowRouteSource",
    "label" TEXT,
    "assigneeUserId" TEXT,
    "assigneeEmployeeId" TEXT,
    "assigneePositionId" TEXT,
    "capabilityCode" TEXT,
    "originalAssigneeUserId" TEXT,
    "delegationId" TEXT,
    "status" "core"."WorkflowTaskStatus" NOT NULL DEFAULT 'WAITING',
    "activatedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "remindedAt" TIMESTAMP(3),
    "reminderCount" INTEGER NOT NULL DEFAULT 0,
    "escalatedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "decisionComment" TEXT,
    "isOverride" BOOLEAN NOT NULL DEFAULT false,
    "overrideReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workflow_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_events" (
    "id" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "taskId" TEXT,
    "eventType" TEXT NOT NULL,
    "actorUserId" TEXT,
    "comment" TEXT,
    "data" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workflow_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_delegations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "core"."WorkflowDelegationKind" NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "toUserId" TEXT NOT NULL,
    "workflowKey" TEXT,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "endsOn" TIMESTAMP(3),
    "reason" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,

    CONSTRAINT "workflow_delegations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."workflow_approver_overrides" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subjectEmployeeId" TEXT NOT NULL,
    "approverUserId" TEXT NOT NULL,
    "workflowKey" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedByUserId" TEXT,

    CONSTRAINT "workflow_approver_overrides_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "workflow_definitions_organizationId_workflowKey_idx" ON "core"."workflow_definitions"("organizationId", "workflowKey");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_definitions_organizationId_workflowKey_sourceType__key" ON "core"."workflow_definitions"("organizationId", "workflowKey", "sourceType", "sourceKey", "category", "contentHash");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_definition_steps_definitionId_sequence_key" ON "core"."workflow_definition_steps"("definitionId", "sequence");

-- CreateIndex
CREATE INDEX "workflow_instances_organizationId_workflowKey_status_idx" ON "core"."workflow_instances"("organizationId", "workflowKey", "status");

-- CreateIndex
CREATE INDEX "workflow_instances_subjectEmployeeId_idx" ON "core"."workflow_instances"("subjectEmployeeId");

-- CreateIndex
CREATE INDEX "workflow_instances_resubmissionOfSubjectId_idx" ON "core"."workflow_instances"("resubmissionOfSubjectId");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_instances_subjectType_subjectId_mode_key" ON "core"."workflow_instances"("subjectType", "subjectId", "mode");

-- CreateIndex
CREATE INDEX "workflow_tasks_assigneeUserId_status_idx" ON "core"."workflow_tasks"("assigneeUserId", "status");

-- CreateIndex
CREATE INDEX "workflow_tasks_status_dueAt_idx" ON "core"."workflow_tasks"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_tasks_instanceId_sequence_key" ON "core"."workflow_tasks"("instanceId", "sequence");

-- CreateIndex
CREATE INDEX "workflow_events_instanceId_createdAt_idx" ON "core"."workflow_events"("instanceId", "createdAt");

-- CreateIndex
CREATE INDEX "workflow_events_taskId_idx" ON "core"."workflow_events"("taskId");

-- CreateIndex
CREATE INDEX "workflow_delegations_organizationId_fromUserId_kind_idx" ON "core"."workflow_delegations"("organizationId", "fromUserId", "kind");

-- CreateIndex
CREATE INDEX "workflow_delegations_toUserId_idx" ON "core"."workflow_delegations"("toUserId");

-- CreateIndex
CREATE INDEX "workflow_approver_overrides_organizationId_subjectEmployeeI_idx" ON "core"."workflow_approver_overrides"("organizationId", "subjectEmployeeId");

-- CreateIndex
CREATE INDEX "workflow_approver_overrides_approverUserId_idx" ON "core"."workflow_approver_overrides"("approverUserId");

-- AddForeignKey
ALTER TABLE "core"."workflow_definitions" ADD CONSTRAINT "workflow_definitions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_definition_steps" ADD CONSTRAINT "workflow_definition_steps_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "core"."workflow_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_instances" ADD CONSTRAINT "workflow_instances_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_instances" ADD CONSTRAINT "workflow_instances_definitionId_fkey" FOREIGN KEY ("definitionId") REFERENCES "core"."workflow_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_tasks" ADD CONSTRAINT "workflow_tasks_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "core"."workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_events" ADD CONSTRAINT "workflow_events_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "core"."workflow_instances"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_events" ADD CONSTRAINT "workflow_events_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "core"."workflow_tasks"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_delegations" ADD CONSTRAINT "workflow_delegations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."workflow_approver_overrides" ADD CONSTRAINT "workflow_approver_overrides_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Engine setting (defaults: shadow mode, reminders and escalation off).
INSERT INTO "core"."domain_settings" (
  "id", "organizationId", "settingCode", "moduleKey", "name", "description",
  "dataType", "value", "isSensitive", "status", "effectiveFrom", "version",
  "createdAt", "updatedAt"
)
SELECT
  'dset_' || substr(md5(o."id" || ':workflow.engine'), 1, 24),
  o."id",
  'workflow.engine',
  'hr',
  'Workflow engine',
  'Approval engine switches. leaveMode: SHADOW (legacy leave routing decides; the engine computes its route beside it for comparison) or AUTHORITATIVE (the engine routes new leave requests). remindersEnabled/escalationEnabled: background reminders then escalation for pending engine steps; reminderAfterHours, escalateAfterHours.',
  'JSON',
  '{"leaveMode": "SHADOW", "remindersEnabled": false, "escalationEnabled": false, "reminderAfterHours": 48, "escalateAfterHours": 120}'::jsonb,
  false,
  'ACTIVE',
  CURRENT_TIMESTAMP,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."organizations" o
ON CONFLICT ("organizationId", "settingCode") DO NOTHING;
