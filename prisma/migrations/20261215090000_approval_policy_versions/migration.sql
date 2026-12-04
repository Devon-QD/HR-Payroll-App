-- Approval policies phase 2 (v0.40.0): versioned routes per business process.
-- Additive only: one enum and one new table. No existing row is changed; the
-- first version of each process is recorded only when someone edits it.

-- CreateEnum
CREATE TYPE "core"."ApprovalPolicyStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'ACTIVE', 'SUPERSEDED', 'DISCARDED');

-- CreateTable
CREATE TABLE "core"."approval_policy_versions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "processKey" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "core"."ApprovalPolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "config" JSONB NOT NULL,
    "changeNote" TEXT,
    "effectiveFrom" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "activatedByUserId" TEXT,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "approval_policy_versions_organizationId_processKey_status_idx" ON "core"."approval_policy_versions"("organizationId", "processKey", "status");

-- CreateIndex
CREATE INDEX "approval_policy_versions_status_effectiveFrom_idx" ON "core"."approval_policy_versions"("status", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "approval_policy_versions_organizationId_processKey_version_key" ON "core"."approval_policy_versions"("organizationId", "processKey", "version");

-- AddForeignKey
ALTER TABLE "core"."approval_policy_versions" ADD CONSTRAINT "approval_policy_versions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

