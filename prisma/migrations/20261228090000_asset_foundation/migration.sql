-- Enterprise asset foundation (phase A): condition values, certainty of
-- historical dates and cost, recorded whereabouts, normalised identifiers,
-- historical-record markers, and the original date of historical custody.
-- Additive only. No existing value is changed: the new columns stay null
-- ("not recorded") except the two identifier keys, which are derived from
-- the existing serial number and asset tag by a trigger.

-- AlterEnum (new values only; nothing uses them inside this migration)
ALTER TYPE "assets"."AssetCondition" ADD VALUE IF NOT EXISTS 'EXCELLENT';
ALTER TYPE "assets"."AssetCondition" ADD VALUE IF NOT EXISTS 'DAMAGED';
ALTER TYPE "assets"."AssetCondition" ADD VALUE IF NOT EXISTS 'BEYOND_REPAIR';
ALTER TYPE "assets"."AssetCondition" ADD VALUE IF NOT EXISTS 'NOT_ASSESSED';

-- AlterTable
ALTER TABLE "assets"."assets"
ADD COLUMN "purchaseDatePrecision" TEXT,
ADD COLUMN "receivedDatePrecision" TEXT,
ADD COLUMN "warrantyEndsOnPrecision" TEXT,
ADD COLUMN "purchaseCostCertainty" TEXT,
ADD COLUMN "whereabouts" TEXT,
ADD COLUMN "whereaboutsRecordedAt" TIMESTAMP(3),
ADD COLUMN "serialNumberKey" TEXT,
ADD COLUMN "assetTagKey" TEXT,
ADD COLUMN "isHistoricalRecord" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "informationSource" TEXT;

ALTER TABLE "assets"."asset_assignments"
ADD COLUMN "originalAssignedOn" DATE,
ADD COLUMN "originalAssignedPrecision" TEXT;

-- Allowed values (the checks test only the new columns)
ALTER TABLE "assets"."assets"
ADD CONSTRAINT "assets_purchaseDatePrecision_check" CHECK ("purchaseDatePrecision" IS NULL OR "purchaseDatePrecision" IN ('EXACT','MONTH','YEAR','ESTIMATED','UNKNOWN','NOT_APPLICABLE')),
ADD CONSTRAINT "assets_receivedDatePrecision_check" CHECK ("receivedDatePrecision" IS NULL OR "receivedDatePrecision" IN ('EXACT','MONTH','YEAR','ESTIMATED','UNKNOWN','NOT_APPLICABLE')),
ADD CONSTRAINT "assets_warrantyEndsOnPrecision_check" CHECK ("warrantyEndsOnPrecision" IS NULL OR "warrantyEndsOnPrecision" IN ('EXACT','MONTH','YEAR','ESTIMATED','UNKNOWN','NOT_APPLICABLE')),
ADD CONSTRAINT "assets_purchaseCostCertainty_check" CHECK ("purchaseCostCertainty" IS NULL OR "purchaseCostCertainty" IN ('KNOWN','ESTIMATED','UNKNOWN','CONFIRMED_ZERO','NOT_APPLICABLE')),
ADD CONSTRAINT "assets_whereabouts_check" CHECK ("whereabouts" IS NULL OR "whereabouts" IN ('AT_HOME_LOCATION','WITH_CUSTODIAN','AUTHORISED_OFF_SITE','TEMPORARILY_TRANSFERRED','IN_TRANSIT','EXTERNAL_REPAIR','IN_STORAGE','NOT_VERIFIED'));

ALTER TABLE "assets"."asset_assignments"
ADD CONSTRAINT "asset_assignments_originalAssignedPrecision_check" CHECK ("originalAssignedPrecision" IS NULL OR "originalAssignedPrecision" IN ('EXACT','MONTH','YEAR','ESTIMATED','UNKNOWN'));

-- Normalised identifier: letters and digits only, upper case; placeholders
-- such as "N/A", "unknown" or "none" mean no identifier and never collide.
CREATE OR REPLACE FUNCTION "assets"."asset_identifier_key"(value TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN k = '' OR k IN ('NA','NONE','NIL','NULL','UNKNOWN','NOTRECORDED','NOTFOUND','NOTAPPLICABLE','TBD','TBA','PENDING','NOSERIAL','NOTAG','NOSN') THEN NULL
    ELSE k
  END
  FROM (SELECT upper(regexp_replace(coalesce(value, ''), '[^A-Za-z0-9]', '', 'g')) AS k) AS s
$$;

CREATE OR REPLACE FUNCTION "assets"."asset_set_identifier_keys"() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  NEW."serialNumberKey" := "assets"."asset_identifier_key"(NEW."serialNumber");
  NEW."assetTagKey" := "assets"."asset_identifier_key"(NEW."assetTag");
  RETURN NEW;
END
$$;

CREATE TRIGGER "assets_identifier_keys"
BEFORE INSERT OR UPDATE ON "assets"."assets"
FOR EACH ROW EXECUTE FUNCTION "assets"."asset_set_identifier_keys"();

-- Fill the keys for existing rows (the trigger recomputes them; nothing
-- else changes). updatedAt is left as it was.
UPDATE "assets"."assets" SET "serialNumberKey" = NULL;

-- CreateIndex
CREATE UNIQUE INDEX "assets_organizationId_serialNumberKey_key" ON "assets"."assets"("organizationId", "serialNumberKey");
CREATE UNIQUE INDEX "assets_organizationId_assetTagKey_key" ON "assets"."assets"("organizationId", "assetTagKey");
