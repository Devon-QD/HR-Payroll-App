-- Monthly asset register counts (for the Assets page trends).
--
-- ADDITIVE ONLY, under the no-overwrite rule: one new table. No existing
-- table is altered and no existing row is inserted, updated or deleted.

-- CreateTable
CREATE TABLE "assets"."asset_count_snapshots" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "assigned" INTEGER NOT NULL,
    "available" INTEGER NOT NULL,
    "inRepair" INTEGER NOT NULL,
    "overdueLoans" INTEGER NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_count_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_count_snapshots_organizationId_periodKey_key" ON "assets"."asset_count_snapshots"("organizationId", "periodKey");
