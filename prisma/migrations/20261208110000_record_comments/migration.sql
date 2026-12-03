-- Comments on employee and asset records.
--
-- ADDITIVE ONLY, under the no-overwrite rule: two new enums and one new
-- table. No existing table is altered and no existing row is inserted,
-- updated or deleted.

-- CreateEnum
CREATE TYPE "core"."RecordCommentEntity" AS ENUM ('EMPLOYEE', 'ASSET');

-- CreateEnum
CREATE TYPE "core"."RecordCommentVisibility" AS ENUM ('INTERNAL', 'EMPLOYEE');

-- CreateTable
CREATE TABLE "core"."record_comments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entity" "core"."RecordCommentEntity" NOT NULL,
    "entityId" TEXT NOT NULL,
    "visibility" "core"."RecordCommentVisibility" NOT NULL DEFAULT 'INTERNAL',
    "body" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "mentionUserIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "attachmentName" TEXT,
    "attachmentKey" TEXT,
    "attachmentMime" TEXT,
    "attachmentSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedByUserId" TEXT,

    CONSTRAINT "record_comments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "record_comments_organizationId_entity_entityId_createdAt_idx" ON "core"."record_comments"("organizationId", "entity", "entityId", "createdAt");
