-- Workflow Studio, step 4: more kinds of stage, and a second person checking a
-- workflow before it is published. Additive only: no stored row is changed.
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE IF NOT EXISTS 'SELF_ASSESS';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE IF NOT EXISTS 'EVALUATE';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE IF NOT EXISTS 'MODERATE';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE IF NOT EXISTS 'RESPOND';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE IF NOT EXISTS 'PLAN';
ALTER TYPE "core"."WorkflowStepAction" ADD VALUE IF NOT EXISTS 'RECORD';

ALTER TYPE "core"."ApprovalPolicyStatus" ADD VALUE IF NOT EXISTS 'SUBMITTED' AFTER 'DRAFT';

ALTER TABLE "core"."approval_policy_versions"
  ADD COLUMN "editedByUserId" TEXT,
  ADD COLUMN "submittedByUserId" TEXT,
  ADD COLUMN "submittedAt" TIMESTAMP(3),
  ADD COLUMN "reviewedByUserId" TEXT,
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "reviewNote" TEXT,
  ADD COLUMN "impact" JSONB;
