-- Drafts for new employees and assets (draft → review → approve).
--
-- ADDITIVE ONLY, under the no-overwrite rule: two new enums and one new
-- table. No existing table is altered and no existing row is inserted,
-- updated or deleted. Approving a draft creates the record through the
-- app's usual create path.

-- CreateEnum
CREATE TYPE "core"."RecordDraftKind" AS ENUM ('EMPLOYEE', 'ASSET');

-- CreateEnum
CREATE TYPE "core"."RecordDraftStatus" AS ENUM ('SUBMITTED', 'RETURNED', 'APPROVED', 'DISCARDED');

-- CreateTable
CREATE TABLE "core"."record_drafts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "core"."RecordDraftKind" NOT NULL,
    "status" "core"."RecordDraftStatus" NOT NULL DEFAULT 'SUBMITTED',
    "title" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdByUserId" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "returnNote" TEXT,
    "resultId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "record_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "record_drafts_organizationId_kind_status_idx" ON "core"."record_drafts"("organizationId", "kind", "status");

-- CreateIndex
CREATE INDEX "record_drafts_createdByUserId_status_idx" ON "core"."record_drafts"("createdByUserId", "status");
