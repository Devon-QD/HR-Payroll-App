-- Inventory phase 4: stocktakes.
--
-- Two new tables in the inventory schema: stocktakes (one count, its scope
-- and who counted and approved it) and stocktake_lines (expected and counted
-- quantity per item, place and batch). Approving a count posts one
-- STOCKTAKE movement through the stock engine; these tables never change a
-- balance themselves.
--
-- Additive only: no existing table, column or row is changed.

-- CreateTable
CREATE TABLE "inventory"."stocktakes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'COUNTING',
    "blind" BOOLEAN NOT NULL DEFAULT false,
    "locationIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "categoryIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedByUserId" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "submittedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "decisionNote" TEXT,
    "transactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stocktakes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."stocktake_lines" (
    "id" TEXT NOT NULL,
    "stocktakeId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "batchId" TEXT,
    "expected" DECIMAL(14,3) NOT NULL,
    "counted" DECIMAL(14,3),
    "countedAt" TIMESTAMP(3),
    "countedByUserId" TEXT,
    "reason" TEXT,
    "note" TEXT,
    "addedDuringCount" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stocktake_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stocktakes_transactionId_key" ON "inventory"."stocktakes"("transactionId");

-- CreateIndex
CREATE INDEX "stocktakes_organizationId_status_idx" ON "inventory"."stocktakes"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stocktakes_organizationId_number_key" ON "inventory"."stocktakes"("organizationId", "number");

-- CreateIndex
CREATE INDEX "stocktake_lines_itemId_idx" ON "inventory"."stocktake_lines"("itemId");

-- CreateIndex
CREATE INDEX "stocktake_lines_locationId_idx" ON "inventory"."stocktake_lines"("locationId");

-- CreateIndex
CREATE UNIQUE INDEX "stocktake_lines_stocktakeId_itemId_locationId_batchId_key" ON "inventory"."stocktake_lines"("stocktakeId", "itemId", "locationId", "batchId") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "inventory"."stocktakes" ADD CONSTRAINT "stocktakes_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "inventory"."transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stocktake_lines" ADD CONSTRAINT "stocktake_lines_stocktakeId_fkey" FOREIGN KEY ("stocktakeId") REFERENCES "inventory"."stocktakes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stocktake_lines" ADD CONSTRAINT "stocktake_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stocktake_lines" ADD CONSTRAINT "stocktake_lines_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."stocktake_lines" ADD CONSTRAINT "stocktake_lines_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "inventory"."batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Checks (a second guard behind the app's own rules)
ALTER TABLE "inventory"."stocktakes" ADD CONSTRAINT "stocktakes_status"
  CHECK ("status" IN ('COUNTING','SUBMITTED','APPROVED','CANCELLED'));
ALTER TABLE "inventory"."stocktakes" ADD CONSTRAINT "stocktakes_approved_posted"
  CHECK ("status" <> 'APPROVED' OR "decidedAt" IS NOT NULL);
ALTER TABLE "inventory"."stocktake_lines" ADD CONSTRAINT "stocktake_lines_quantities"
  CHECK ("expected" >= 0 AND ("counted" IS NULL OR "counted" >= 0));
ALTER TABLE "inventory"."stocktake_lines" ADD CONSTRAINT "stocktake_lines_reason"
  CHECK ("reason" IS NULL OR "reason" IN ('MISCOUNT','DAMAGED','LOST','UNRECORDED_ISSUE','UNRECORDED_RECEIPT','OTHER'));
