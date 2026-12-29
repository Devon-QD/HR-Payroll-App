-- No longer used: why an asset was retired, lost or stolen, what happened to it
-- and the money received. Additive: one new, empty table. Earlier retirements
-- stay in the log and are read from there; nothing is copied or changed.
CREATE TABLE "assets"."asset_disposals" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "status" "assets"."AssetStatus" NOT NULL,
  "disposedOn" DATE NOT NULL,
  "reason" TEXT,
  "outcome" TEXT,
  "proceeds" DECIMAL(14,2),
  "currencyCode" TEXT,
  "note" TEXT,
  "departmentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdByUserId" TEXT,
  "reversedAt" TIMESTAMP(3),
  "reversedByUserId" TEXT,
  CONSTRAINT "asset_disposals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "asset_disposals_reason" CHECK ("reason" IS NULL OR "reason" IN ('TOO_OLD', 'DAMAGED', 'TOO_SLOW', 'LOST', 'STOLEN', 'OTHER')),
  CONSTRAINT "asset_disposals_outcome" CHECK ("outcome" IS NULL OR "outcome" IN ('THROWN_AWAY', 'SOLD', 'GIVEN_AWAY', 'PARTS', 'STORED', 'SUPPLIER')),
  CONSTRAINT "asset_disposals_proceeds" CHECK ("proceeds" IS NULL OR ("proceeds" >= 0 AND "outcome" = 'SOLD'))
);
CREATE INDEX "asset_disposals_organizationId_disposedOn_idx" ON "assets"."asset_disposals"("organizationId", "disposedOn");
CREATE INDEX "asset_disposals_assetId_idx" ON "assets"."asset_disposals"("assetId");
-- One standing record per asset; putting it back in use ends that record.
CREATE UNIQUE INDEX "asset_disposals_one_standing" ON "assets"."asset_disposals"("assetId") WHERE "reversedAt" IS NULL;
ALTER TABLE "assets"."asset_disposals" ADD CONSTRAINT "asset_disposals_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets"."asset_disposals" ADD CONSTRAINT "asset_disposals_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "hr"."departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
