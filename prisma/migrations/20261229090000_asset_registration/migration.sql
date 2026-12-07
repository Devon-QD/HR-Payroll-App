-- Asset enterprise phase B: Standard / Advanced Add.
-- Additive only. Existing fields become STANDARD, so the form they appear on
-- today does not change; nothing else is touched.

ALTER TABLE "assets"."asset_field_definitions"
  ADD COLUMN "entryLevel" TEXT NOT NULL DEFAULT 'STANDARD',
  ADD COLUMN "unit" TEXT;

ALTER TABLE "assets"."asset_field_definitions"
  ADD CONSTRAINT "asset_field_definitions_entry_level"
    CHECK ("entryLevel" IN ('STANDARD', 'ADVANCED')),
  ADD CONSTRAINT "asset_field_definitions_required_standard"
    CHECK (NOT "required" OR "entryLevel" = 'STANDARD'),
  ADD CONSTRAINT "asset_field_definitions_unit"
    CHECK ("unit" IS NULL OR char_length("unit") BETWEEN 1 AND 20);
