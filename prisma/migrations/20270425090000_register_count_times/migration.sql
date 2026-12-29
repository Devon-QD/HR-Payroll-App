-- How often each register is counted. Additive: three empty columns. No row is changed.
-- Empty = the usual (what staff take: monthly, other supplies: every 3 months, equipment: yearly). 0 = never.
ALTER TABLE "assets"."asset_management_groups"
  ADD COLUMN "countSelfServeMonths" INTEGER,
  ADD COLUMN "countSuppliesMonths" INTEGER,
  ADD COLUMN "checkEquipmentMonths" INTEGER;
