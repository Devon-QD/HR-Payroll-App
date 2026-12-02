-- Archive for Messages and Notifications (per person).
--
-- ADDITIVE ONLY, under the no-overwrite rule: one new enum and one new
-- table. No existing table is altered and no existing row is inserted,
-- updated or deleted. Archiving writes only to this table.

-- CreateEnum
CREATE TYPE "core"."ArchivedItemKind" AS ENUM ('CONVERSATION', 'REQUEST', 'NOTIFICATION');

-- CreateTable
CREATE TABLE "core"."user_archives" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "core"."ArchivedItemKind" NOT NULL,
    "itemId" TEXT NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_archives_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_archives_userId_kind_itemId_key" ON "core"."user_archives"("userId", "kind", "itemId");

-- CreateIndex
CREATE INDEX "user_archives_userId_kind_idx" ON "core"."user_archives"("userId", "kind");
