-- Asset platform slice 1c: location tree, name history, aliases, merge
-- redirects.
--
-- ADDITIVE ONLY, under the no-overwrite rule: two nullable columns on
-- core.locations (parentId, kind) and three new tables. No existing row is
-- inserted, updated or deleted: existing locations stay top-level and
-- unclassified until an administrator places them. Name history starts at
-- the first rename (the name in use before it is recorded then).

-- AlterTable
ALTER TABLE "core"."locations" ADD COLUMN     "kind" TEXT,
ADD COLUMN     "parentId" TEXT;

-- CreateTable
CREATE TABLE "core"."location_names" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveUntil" TIMESTAMP(3),
    "reason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_names_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."location_aliases" (
    "id" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "alias" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."location_redirects" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fromLocationId" TEXT NOT NULL,
    "toLocationId" TEXT NOT NULL,
    "reason" TEXT,
    "summary" JSONB,
    "mergedByUserId" TEXT,
    "mergedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_redirects_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "location_names_locationId_effectiveFrom_idx" ON "core"."location_names"("locationId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "location_aliases_normalized_idx" ON "core"."location_aliases"("normalized");

-- CreateIndex
CREATE UNIQUE INDEX "location_aliases_locationId_normalized_key" ON "core"."location_aliases"("locationId", "normalized");

-- CreateIndex
CREATE UNIQUE INDEX "location_redirects_fromLocationId_key" ON "core"."location_redirects"("fromLocationId");

-- CreateIndex
CREATE INDEX "location_redirects_organizationId_idx" ON "core"."location_redirects"("organizationId");

-- CreateIndex
CREATE INDEX "location_redirects_toLocationId_idx" ON "core"."location_redirects"("toLocationId");

-- CreateIndex
CREATE INDEX "locations_parentId_idx" ON "core"."locations"("parentId");

-- AddForeignKey
ALTER TABLE "core"."locations" ADD CONSTRAINT "locations_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."location_names" ADD CONSTRAINT "location_names_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."location_aliases" ADD CONSTRAINT "location_aliases_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."location_redirects" ADD CONSTRAINT "location_redirects_fromLocationId_fkey" FOREIGN KEY ("fromLocationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."location_redirects" ADD CONSTRAINT "location_redirects_toLocationId_fkey" FOREIGN KEY ("toLocationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Catalogue values, and no location is its own parent.
ALTER TABLE "core"."locations"
  ADD CONSTRAINT "locations_kind"
  CHECK ("kind" IS NULL OR "kind" IN ('SITE', 'BUILDING', 'FLOOR', 'ZONE', 'ROOM', 'STORAGE', 'AREA'));
ALTER TABLE "core"."locations"
  ADD CONSTRAINT "locations_not_own_parent"
  CHECK ("parentId" IS NULL OR "parentId" <> "id");
ALTER TABLE "core"."location_redirects"
  ADD CONSTRAINT "location_redirects_not_self"
  CHECK ("fromLocationId" <> "toLocationId");
