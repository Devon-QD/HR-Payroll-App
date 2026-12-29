-- "I have seen it": someone saw the asset, when and where. Only this needs a
-- record of its own; giving out, taking back, moves and verifications are
-- already recorded and count as seen too. Additive: one new, empty table.
CREATE TABLE "assets"."asset_sightings" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "locationId" TEXT,
  "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "seenByUserId" TEXT,
  CONSTRAINT "asset_sightings_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "asset_sightings_assetId_seenAt_idx" ON "assets"."asset_sightings"("assetId", "seenAt");
CREATE INDEX "asset_sightings_locationId_idx" ON "assets"."asset_sightings"("locationId");

ALTER TABLE "assets"."asset_sightings" ADD CONSTRAINT "asset_sightings_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets"."asset_sightings" ADD CONSTRAINT "asset_sightings_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
