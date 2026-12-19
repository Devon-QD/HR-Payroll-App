-- v0.198.0: link assets to the shared supplier register. Additive.
-- The typed supplier text on each asset is kept exactly as it is.

ALTER TABLE "assets"."assets" ADD COLUMN "supplierId" TEXT;

CREATE INDEX "assets_supplierId_idx" ON "assets"."assets"("supplierId");

ALTER TABLE "assets"."assets"
  ADD CONSTRAINT "assets_supplierId_fkey" FOREIGN KEY ("supplierId")
  REFERENCES "inventory"."suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Owner approved 2026-12-19: link existing supplier text to supplier records.
-- 1. A supplier record for each supplier name typed on assets that the
--    register does not have yet (matched ignoring case and outer spaces).
--    New rows only; existing suppliers are not changed.
INSERT INTO "inventory"."suppliers" ("id", "organizationId", "name", "createdAt", "updatedAt")
SELECT
  'sup' || substr(md5(random()::text || clock_timestamp()::text || named."organizationId" || named."key"), 1, 22),
  named."organizationId",
  named."name",
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM (
  SELECT a."organizationId", lower(btrim(a."supplierName")) AS "key", mode() WITHIN GROUP (ORDER BY btrim(a."supplierName")) AS "name"
  FROM "assets"."assets" a
  WHERE a."supplierName" IS NOT NULL AND btrim(a."supplierName") <> ''
  GROUP BY a."organizationId", lower(btrim(a."supplierName"))
) named
WHERE NOT EXISTS (
  SELECT 1 FROM "inventory"."suppliers" s
  WHERE s."organizationId" = named."organizationId" AND lower(btrim(s."name")) = named."key"
)
ON CONFLICT ("organizationId", "name") DO NOTHING;

-- 2. Fill the new link only (supplierName is not touched).
UPDATE "assets"."assets" a
SET "supplierId" = (
  SELECT s."id" FROM "inventory"."suppliers" s
  WHERE s."organizationId" = a."organizationId" AND lower(btrim(s."name")) = lower(btrim(a."supplierName"))
  ORDER BY s."isActive" DESC, s."createdAt" ASC
  LIMIT 1
)
WHERE a."supplierId" IS NULL AND a."supplierName" IS NOT NULL AND btrim(a."supplierName") <> '';
