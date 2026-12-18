-- Consumables: stock of toner, paper, cleaning supplies and anything else
-- the organisation keeps on a shelf and hands out.
--
-- ADDITIVE ONLY, under the no-overwrite rule: new tables in the "assets"
-- schema, two new permissions, and grants added to system roles that already
-- hold the matching asset permission. No existing table is altered and no
-- existing row is updated or deleted.
--
-- Stock on hand is never stored: it is the sum of consumable_movements for an
-- item in a store. Nothing per organisation is inserted, so
-- core.add_organization_defaults needs no change (categories are offered in
-- the app with one click).


-- CreateTable
CREATE TABLE "assets"."consumable_categories" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "hasColour" BOOLEAN NOT NULL DEFAULT false,
    "hasYield" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."suppliers" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "leadTimeDays" INTEGER,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_items" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "partNumber" TEXT,
    "barcode" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'each',
    "purchaseUnit" TEXT,
    "unitsPerPurchase" INTEGER NOT NULL DEFAULT 1,
    "colour" TEXT,
    "ratedYield" INTEGER,
    "tracksExpiry" BOOLEAN NOT NULL DEFAULT false,
    "vendorSupplied" BOOLEAN NOT NULL DEFAULT false,
    "standardCost" DECIMAL(12,2),
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_item_suppliers" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierPartNumber" TEXT,
    "price" DECIMAL(12,2),
    "isPreferred" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_item_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_fits" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "assetId" TEXT,
    "manufacturer" TEXT,
    "modelName" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consumable_fits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_stores" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consumable_stores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_stock_levels" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "lowLevel" INTEGER NOT NULL DEFAULT 0,
    "reorderPoint" INTEGER NOT NULL DEFAULT 0,
    "maxLevel" INTEGER NOT NULL DEFAULT 0,
    "reorderMode" TEXT NOT NULL DEFAULT 'UP_TO_MAX',
    "reorderQty" INTEGER,
    "alertsOn" BOOLEAN NOT NULL DEFAULT true,
    "shelf" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_stock_levels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_movements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitCost" DECIMAL(12,2),
    "supplierId" TEXT,
    "reference" TEXT,
    "orderLineId" TEXT,
    "assetId" TEXT,
    "employeeId" TEXT,
    "departmentId" TEXT,
    "meterReading" INTEGER,
    "expiresOn" DATE,
    "reason" TEXT,
    "note" TEXT,
    "countLineId" TEXT,
    "ticketId" TEXT,
    "transferId" TEXT,
    "kitId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consumable_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_orders" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "expectedOn" DATE,
    "note" TEXT,
    "requestedByUserId" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "orderedByUserId" TEXT,
    "orderedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_order_lines" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DECIMAL(12,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consumable_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_counts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "note" TEXT,
    "startedByUserId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedByUserId" TEXT,
    "submittedAt" TIMESTAMP(3),
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_counts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_count_lines" (
    "id" TEXT NOT NULL,
    "countId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "expected" INTEGER NOT NULL,
    "counted" INTEGER,
    "reason" TEXT,
    "countedByUserId" TEXT,
    "countedAt" TIMESTAMP(3),

    CONSTRAINT "consumable_count_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_kits" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "forNewStarters" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_kits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_kit_lines" (
    "id" TEXT NOT NULL,
    "kitId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "consumable_kit_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."consumable_budgets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "consumable_budgets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "consumable_categories_organizationId_name_key" ON "assets"."consumable_categories"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_organizationId_name_key" ON "assets"."suppliers"("organizationId", "name");

-- CreateIndex
CREATE INDEX "consumable_items_organizationId_categoryId_idx" ON "assets"."consumable_items"("organizationId", "categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_items_organizationId_partNumber_key" ON "assets"."consumable_items"("organizationId", "partNumber");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_items_organizationId_barcode_key" ON "assets"."consumable_items"("organizationId", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_item_suppliers_itemId_supplierId_key" ON "assets"."consumable_item_suppliers"("itemId", "supplierId");

-- CreateIndex
CREATE INDEX "consumable_fits_organizationId_modelName_idx" ON "assets"."consumable_fits"("organizationId", "modelName");

-- CreateIndex
CREATE INDEX "consumable_fits_assetId_idx" ON "assets"."consumable_fits"("assetId");

-- CreateIndex
CREATE INDEX "consumable_fits_itemId_idx" ON "assets"."consumable_fits"("itemId");

-- CreateIndex
CREATE INDEX "consumable_stores_organizationId_idx" ON "assets"."consumable_stores"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_stores_locationId_key" ON "assets"."consumable_stores"("locationId");

-- CreateIndex
CREATE INDEX "consumable_stock_levels_organizationId_locationId_idx" ON "assets"."consumable_stock_levels"("organizationId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_stock_levels_itemId_locationId_key" ON "assets"."consumable_stock_levels"("itemId", "locationId");

-- CreateIndex
CREATE INDEX "consumable_movements_organizationId_itemId_locationId_idx" ON "assets"."consumable_movements"("organizationId", "itemId", "locationId");

-- CreateIndex
CREATE INDEX "consumable_movements_organizationId_occurredAt_idx" ON "assets"."consumable_movements"("organizationId", "occurredAt");

-- CreateIndex
CREATE INDEX "consumable_movements_assetId_idx" ON "assets"."consumable_movements"("assetId");

-- CreateIndex
CREATE INDEX "consumable_movements_employeeId_idx" ON "assets"."consumable_movements"("employeeId");

-- CreateIndex
CREATE INDEX "consumable_movements_orderLineId_idx" ON "assets"."consumable_movements"("orderLineId");

-- CreateIndex
CREATE INDEX "consumable_movements_ticketId_idx" ON "assets"."consumable_movements"("ticketId");

-- CreateIndex
CREATE INDEX "consumable_orders_organizationId_status_idx" ON "assets"."consumable_orders"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_orders_organizationId_number_key" ON "assets"."consumable_orders"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_order_lines_orderId_itemId_key" ON "assets"."consumable_order_lines"("orderId", "itemId");

-- CreateIndex
CREATE INDEX "consumable_counts_organizationId_status_idx" ON "assets"."consumable_counts"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_count_lines_countId_itemId_key" ON "assets"."consumable_count_lines"("countId", "itemId");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_kits_organizationId_name_key" ON "assets"."consumable_kits"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_kit_lines_kitId_itemId_key" ON "assets"."consumable_kit_lines"("kitId", "itemId");

-- CreateIndex
CREATE INDEX "consumable_budgets_organizationId_year_idx" ON "assets"."consumable_budgets"("organizationId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "consumable_budgets_departmentId_year_key" ON "assets"."consumable_budgets"("departmentId", "year");

-- AddForeignKey
ALTER TABLE "assets"."consumable_items" ADD CONSTRAINT "consumable_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "assets"."consumable_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_item_suppliers" ADD CONSTRAINT "consumable_item_suppliers_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "assets"."consumable_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_item_suppliers" ADD CONSTRAINT "consumable_item_suppliers_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "assets"."suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_fits" ADD CONSTRAINT "consumable_fits_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "assets"."consumable_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_fits" ADD CONSTRAINT "consumable_fits_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_stores" ADD CONSTRAINT "consumable_stores_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_stock_levels" ADD CONSTRAINT "consumable_stock_levels_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "assets"."consumable_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_stock_levels" ADD CONSTRAINT "consumable_stock_levels_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "assets"."consumable_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "assets"."suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_orderLineId_fkey" FOREIGN KEY ("orderLineId") REFERENCES "assets"."consumable_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "hr"."departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_countLineId_fkey" FOREIGN KEY ("countLineId") REFERENCES "assets"."consumable_count_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_kitId_fkey" FOREIGN KEY ("kitId") REFERENCES "assets"."consumable_kits"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_orders" ADD CONSTRAINT "consumable_orders_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "assets"."suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_orders" ADD CONSTRAINT "consumable_orders_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_order_lines" ADD CONSTRAINT "consumable_order_lines_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "assets"."consumable_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_order_lines" ADD CONSTRAINT "consumable_order_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "assets"."consumable_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_counts" ADD CONSTRAINT "consumable_counts_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_count_lines" ADD CONSTRAINT "consumable_count_lines_countId_fkey" FOREIGN KEY ("countId") REFERENCES "assets"."consumable_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_count_lines" ADD CONSTRAINT "consumable_count_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "assets"."consumable_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_kit_lines" ADD CONSTRAINT "consumable_kit_lines_kitId_fkey" FOREIGN KEY ("kitId") REFERENCES "assets"."consumable_kits"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_kit_lines" ADD CONSTRAINT "consumable_kit_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "assets"."consumable_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."consumable_budgets" ADD CONSTRAINT "consumable_budgets_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "hr"."departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A fit is for one machine or for a model, never neither.
ALTER TABLE "assets"."consumable_fits" ADD CONSTRAINT "consumable_fits_target_check"
  CHECK ("assetId" IS NOT NULL OR "modelName" IS NOT NULL);
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_kind_check"
  CHECK ("kind" IN ('RECEIVE','ISSUE','RETURN','ADJUST','TRANSFER_OUT','TRANSFER_IN','WRITE_OFF'));
ALTER TABLE "assets"."consumable_movements" ADD CONSTRAINT "consumable_movements_quantity_check"
  CHECK ("quantity" <> 0);
ALTER TABLE "assets"."consumable_stock_levels" ADD CONSTRAINT "consumable_stock_levels_mode_check"
  CHECK ("reorderMode" IN ('UP_TO_MAX','FIXED'));
ALTER TABLE "assets"."consumable_stock_levels" ADD CONSTRAINT "consumable_stock_levels_values_check"
  CHECK ("lowLevel" >= 0 AND "reorderPoint" >= 0 AND "maxLevel" >= 0);
ALTER TABLE "assets"."consumable_orders" ADD CONSTRAINT "consumable_orders_status_check"
  CHECK ("status" IN ('DRAFT','SUBMITTED','APPROVED','REJECTED','ORDERED','RECEIVED','CANCELLED'));
ALTER TABLE "assets"."consumable_order_lines" ADD CONSTRAINT "consumable_order_lines_quantity_check"
  CHECK ("quantity" > 0);
ALTER TABLE "assets"."consumable_counts" ADD CONSTRAINT "consumable_counts_status_check"
  CHECK ("status" IN ('OPEN','SUBMITTED','APPROVED','CANCELLED'));
ALTER TABLE "assets"."consumable_kit_lines" ADD CONSTRAINT "consumable_kit_lines_quantity_check"
  CHECK ("quantity" > 0);

-- Permissions.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('consumables.view', 'See supplies stock, movements and usage', 'assets'),
  ('consumables.manage', 'Issue, receive, order and count supplies, and set them up', 'assets')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- consumables.view to system roles that can see the asset register,
-- consumables.manage to system roles that manage assets.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT DISTINCT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."role_permissions" have ON have."roleId" = r."id"
JOIN "core"."permissions" src ON src."id" = have."permissionId"
JOIN "core"."permissions" p
  ON (src."code" = 'assets.view' AND p."code" = 'consumables.view')
  OR (src."code" = 'assets.manage' AND p."code" IN ('consumables.view', 'consumables.manage'))
WHERE r."isSystem" = true
  AND p."isActive" = true
  AND NOT EXISTS (
    SELECT 1 FROM "core"."role_permissions" x
    WHERE x."roleId" = r."id" AND x."permissionId" = p."id"
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
