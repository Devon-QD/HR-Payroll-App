-- "Deleted for me" for help requests in Messages (per person).
--
-- ADDITIVE ONLY, under the no-overwrite rule: one new table. No existing
-- table is altered and no existing row is inserted, updated or deleted.
-- Deleting a request from one's own side writes only to this table; the
-- request itself and the other party's view are untouched.

-- CreateTable
CREATE TABLE "core"."user_deleted_items" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" "core"."ArchivedItemKind" NOT NULL,
    "itemId" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_deleted_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "user_deleted_items_userId_kind_itemId_key" ON "core"."user_deleted_items"("userId", "kind", "itemId");

-- CreateIndex
CREATE INDEX "user_deleted_items_userId_kind_idx" ON "core"."user_deleted_items"("userId", "kind");
