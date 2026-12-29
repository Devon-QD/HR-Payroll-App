-- Every change of an asset's place, kept from now on. Additive: no existing
-- row changes, and moves made before this are not guessed.
-- The database writes the row, so every screen that moves an asset is covered.
CREATE TABLE "assets"."asset_place_changes" (
  "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "fromLocationId" TEXT,
  "toLocationId" TEXT,
  "fromPlaceName" TEXT,
  "toPlaceName" TEXT,
  "source" TEXT NOT NULL DEFAULT 'EDIT',
  "changedByUserId" TEXT,
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "asset_place_changes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "asset_place_changes_assetId_changedAt_idx" ON "assets"."asset_place_changes"("assetId", "changedAt");
CREATE INDEX "asset_place_changes_fromLocationId_idx" ON "assets"."asset_place_changes"("fromLocationId");
CREATE INDEX "asset_place_changes_toLocationId_idx" ON "assets"."asset_place_changes"("toLocationId");

ALTER TABLE "assets"."asset_place_changes" ADD CONSTRAINT "asset_place_changes_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "assets"."asset_place_changes" ADD CONSTRAINT "asset_place_changes_fromLocationId_fkey" FOREIGN KEY ("fromLocationId") REFERENCES "core"."locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "assets"."asset_place_changes" ADD CONSTRAINT "asset_place_changes_toLocationId_fkey" FOREIGN KEY ("toLocationId") REFERENCES "core"."locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The app says who and why with two settings that last for its transaction
-- only (asset-place.ts). Joining two records of one place is not a move.
CREATE OR REPLACE FUNCTION "assets"."asset_record_place_change"() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  move_source TEXT := coalesce(nullif(current_setting('app.asset_move_source', true), ''), 'EDIT');
  old_place TEXT := NULL;
  new_place TEXT := NEW."locationId";
  old_name TEXT := NULL;
  new_name TEXT := NULL;
BEGIN
  IF move_source = 'MERGE' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    old_place := OLD."locationId";
  END IF;
  IF old_place IS NOT DISTINCT FROM new_place THEN
    RETURN NULL;
  END IF;
  -- Names are kept only to be read once the place itself is deleted.
  IF new_place IS NOT NULL THEN
    SELECT "name" INTO new_name FROM "core"."locations" WHERE "id" = new_place;
  END IF;
  IF old_place IS NOT NULL THEN
    SELECT "name" INTO old_name FROM "core"."locations" WHERE "id" = old_place;
    IF NOT FOUND THEN
      -- The place is being deleted, which empties it on its assets.
      SELECT "toPlaceName" INTO old_name FROM "assets"."asset_place_changes"
        WHERE "assetId" = NEW."id" ORDER BY "changedAt" DESC LIMIT 1;
      old_name := coalesce(old_name, 'A place since deleted');
      old_place := NULL;
      move_source := 'PLACE_DELETED';
    END IF;
  END IF;
  INSERT INTO "assets"."asset_place_changes"
    ("organizationId", "assetId", "fromLocationId", "toLocationId", "fromPlaceName", "toPlaceName", "source", "changedByUserId", "changedAt")
  VALUES
    (NEW."organizationId", NEW."id", old_place, new_place, old_name, new_name, move_source,
     nullif(current_setting('app.asset_move_user', true), ''), clock_timestamp() AT TIME ZONE 'UTC');
  RETURN NULL;
END
$$;

CREATE TRIGGER "assets_record_place_change"
AFTER INSERT OR UPDATE OF "locationId" ON "assets"."assets"
FOR EACH ROW EXECUTE FUNCTION "assets"."asset_record_place_change"();
