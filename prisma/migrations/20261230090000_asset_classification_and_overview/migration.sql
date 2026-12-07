-- Asset enterprise phases C and D: classification lists (usage, mobility,
-- ownership) and their links. Additive only: a new table, nullable columns,
-- indexes, foreign keys and checks. No existing row is changed; every asset
-- starts with no classification ("not set").

-- AlterTable
ALTER TABLE "assets"."assets" ADD COLUMN     "mobilityClassificationId" TEXT,
ADD COLUMN     "ownershipClassificationId" TEXT,
ADD COLUMN     "usageClassificationId" TEXT;

-- AlterTable
ALTER TABLE "assets"."asset_category_definitions" ADD COLUMN     "defaultMobilityClassificationId" TEXT,
ADD COLUMN     "defaultOwnershipClassificationId" TEXT,
ADD COLUMN     "defaultUsageClassificationId" TEXT;

-- CreateTable
CREATE TABLE "assets"."asset_classifications" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_classifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asset_classifications_organizationId_kind_isActive_idx" ON "assets"."asset_classifications"("organizationId", "kind", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "asset_classifications_organizationId_kind_code_key" ON "assets"."asset_classifications"("organizationId", "kind", "code");

-- CreateIndex
CREATE INDEX "assets_usageClassificationId_idx" ON "assets"."assets"("usageClassificationId");

-- CreateIndex
CREATE INDEX "assets_mobilityClassificationId_idx" ON "assets"."assets"("mobilityClassificationId");

-- CreateIndex
CREATE INDEX "assets_ownershipClassificationId_idx" ON "assets"."assets"("ownershipClassificationId");

-- AddForeignKey
ALTER TABLE "assets"."assets" ADD CONSTRAINT "assets_usageClassificationId_fkey" FOREIGN KEY ("usageClassificationId") REFERENCES "assets"."asset_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."assets" ADD CONSTRAINT "assets_mobilityClassificationId_fkey" FOREIGN KEY ("mobilityClassificationId") REFERENCES "assets"."asset_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."assets" ADD CONSTRAINT "assets_ownershipClassificationId_fkey" FOREIGN KEY ("ownershipClassificationId") REFERENCES "assets"."asset_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_category_definitions" ADD CONSTRAINT "asset_category_definitions_defaultUsageClassificationId_fkey" FOREIGN KEY ("defaultUsageClassificationId") REFERENCES "assets"."asset_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_category_definitions" ADD CONSTRAINT "asset_category_definitions_defaultMobilityClassificationId_fkey" FOREIGN KEY ("defaultMobilityClassificationId") REFERENCES "assets"."asset_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_category_definitions" ADD CONSTRAINT "asset_category_definitions_defaultOwnershipClassificationI_fkey" FOREIGN KEY ("defaultOwnershipClassificationId") REFERENCES "assets"."asset_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_classifications" ADD CONSTRAINT "asset_classifications_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Value rules (same lists as asset-classification-lists.ts).
ALTER TABLE "assets"."asset_classifications"
  ADD CONSTRAINT "asset_classifications_kind"
    CHECK ("kind" IN ('USAGE', 'MOBILITY', 'OWNERSHIP')),
  ADD CONSTRAINT "asset_classifications_code"
    CHECK ("code" ~ '^[A-Z][A-Z0-9_]{1,39}$'),
  ADD CONSTRAINT "asset_classifications_label"
    CHECK (char_length(btrim("label")) BETWEEN 2 AND 80);
