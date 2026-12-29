-- Which details assets in a category must have. Null = the usual ones for the kind.
-- Additive: one empty column. No row is changed.
ALTER TABLE "assets"."asset_category_definitions" ADD COLUMN "mustHave" JSONB;
