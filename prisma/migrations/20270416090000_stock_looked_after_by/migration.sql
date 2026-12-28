-- Which register looks after a kind of stock (null: same as its parent, or none).
-- Additive: every existing category starts without one, so nobody's access changes.
ALTER TABLE "inventory"."categories" ADD COLUMN "managementGroupId" TEXT;

CREATE INDEX "categories_managementGroupId_idx" ON "inventory"."categories"("managementGroupId");

ALTER TABLE "inventory"."categories" ADD CONSTRAINT "categories_managementGroupId_fkey" FOREIGN KEY ("managementGroupId") REFERENCES "assets"."asset_management_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
