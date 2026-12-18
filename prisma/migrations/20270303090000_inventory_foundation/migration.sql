-- Inventory & Consumables, phase 1: the foundation.
--
-- 1. Replaces the unused tables v0.186.0 added (taken out again in v0.186.1),
--    as the owner decided on 2026-12-18. Their only row of business data, a
--    store (a location that holds supplies), is carried into
--    inventory.location_settings first. The two consumables.* permissions
--    and their grants go; inventory.* permissions replace them.
-- 2. Adds the "inventory" schema: categories, units, items, suppliers,
--    compatibility, locations' inventory settings, batches, the stock ledger
--    (transactions + lines), balances (a projection of the ledger), reorder
--    policies and document number sequences.
-- 3. Locations gain two kinds, SHELF and BIN, for stock.
--
-- No existing table outside the v0.186.0 ones is changed and no other row is
-- updated or deleted. Every statement is safe on installs that never had
-- v0.186.0 (IF EXISTS).

-- ── 3. Location kinds for stock ─────────────────────────────────────────────
ALTER TABLE "core"."locations" DROP CONSTRAINT IF EXISTS "locations_kind";
ALTER TABLE "core"."locations" ADD CONSTRAINT "locations_kind"
  CHECK ("kind" IS NULL OR "kind" IN ('SITE','BUILDING','FLOOR','ZONE','ROOM','STORAGE','AREA','SHELF','BIN'));

-- ── 2. The inventory schema ────────────────────────────────────────────────
-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "inventory";

-- CreateTable
CREATE TABLE "inventory"."categories" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."field_definitions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "fieldType" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT false,
    "options" JSONB,
    "unit" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."units" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "plural" TEXT,
    "allowsFraction" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."items" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "categoryId" TEXT NOT NULL,
    "brand" TEXT,
    "model" TEXT,
    "baseUnitId" TEXT NOT NULL,
    "barcode" TEXT,
    "responsibleDepartmentId" TEXT,
    "photoFileId" TEXT,
    "tracksBatches" BOOLEAN NOT NULL DEFAULT false,
    "tracksExpiry" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "archivedAt" TIMESTAMP(3),
    "mergedIntoId" TEXT,
    "notes" TEXT,
    "attributes" JSONB NOT NULL DEFAULT '{}',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."item_units" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "factor" DECIMAL(14,3) NOT NULL,
    "barcode" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "item_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."item_documents" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'OTHER',
    "notes" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "item_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."suppliers" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactName" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "website" TEXT,
    "address" TEXT,
    "leadTimeDays" INTEGER,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."item_suppliers" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "supplierCode" TEXT,
    "isPreferred" BOOLEAN NOT NULL DEFAULT false,
    "lastPrice" DECIMAL(14,4),
    "lastPurchasedOn" DATE,
    "leadTimeDays" INTEGER,

    CONSTRAINT "item_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."compatibility" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "assetId" TEXT,
    "manufacturer" TEXT,
    "modelName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "compatibility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."location_settings" (
    "locationId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "holdsStock" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "location_settings_pkey" PRIMARY KEY ("locationId")
);

-- CreateTable
CREATE TABLE "inventory"."batches" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "expiresOn" DATE,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."balances" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "batchId" TEXT,
    "onHand" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "reserved" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "balances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."transactions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "postedAt" TIMESTAMP(3),
    "createdByUserId" TEXT NOT NULL,
    "postedByUserId" TEXT,
    "recipientType" TEXT,
    "recipientEmployeeId" TEXT,
    "recipientDepartmentId" TEXT,
    "recipientLocationId" TEXT,
    "recipientAssetId" TEXT,
    "recipientText" TEXT,
    "supplierId" TEXT,
    "reason" TEXT,
    "reference" TEXT,
    "notes" TEXT,
    "idempotencyKey" TEXT,
    "reversesId" TEXT,
    "needsAcknowledgement" BOOLEAN NOT NULL DEFAULT false,
    "acknowledgedAt" TIMESTAMP(3),
    "acknowledgedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."transaction_lines" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "itemId" TEXT NOT NULL,
    "batchId" TEXT,
    "fromLocationId" TEXT,
    "toLocationId" TEXT,
    "quantity" DECIMAL(14,3) NOT NULL,
    "enteredQuantity" DECIMAL(14,3) NOT NULL,
    "enteredUnitId" TEXT NOT NULL,
    "unitCost" DECIMAL(14,4),
    "fromReserved" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "reason" TEXT,

    CONSTRAINT "transaction_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."transaction_documents" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'OTHER',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "transaction_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."reorder_policies" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "categoryId" TEXT,
    "itemId" TEXT,
    "locationId" TEXT,
    "earlyWarnAt" DECIMAL(14,3),
    "reorderAt" DECIMAL(14,3),
    "criticalAt" DECIMAL(14,3),
    "minLevel" DECIMAL(14,3),
    "maxLevel" DECIMAL(14,3),
    "reorderQuantity" DECIMAL(14,3),
    "alertsOn" BOOLEAN NOT NULL DEFAULT true,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "reorder_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory"."sequences" (
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lastValue" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "sequences_pkey" PRIMARY KEY ("organizationId","kind","year")
);

-- CreateIndex
CREATE INDEX "categories_organizationId_isActive_idx" ON "inventory"."categories"("organizationId", "isActive");

-- CreateIndex
CREATE INDEX "categories_parentId_idx" ON "inventory"."categories"("parentId");

-- CreateIndex
CREATE UNIQUE INDEX "categories_organizationId_parentId_name_key" ON "inventory"."categories"("organizationId", "parentId", "name") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "field_definitions_organizationId_categoryId_key_key" ON "inventory"."field_definitions"("organizationId", "categoryId", "key") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "units_organizationId_code_key" ON "inventory"."units"("organizationId", "code");

-- CreateIndex
CREATE INDEX "items_organizationId_status_idx" ON "inventory"."items"("organizationId", "status");

-- CreateIndex
CREATE INDEX "items_categoryId_idx" ON "inventory"."items"("categoryId");

-- CreateIndex
CREATE INDEX "items_responsibleDepartmentId_idx" ON "inventory"."items"("responsibleDepartmentId");

-- CreateIndex
CREATE UNIQUE INDEX "items_organizationId_sku_key" ON "inventory"."items"("organizationId", "sku");

-- CreateIndex
CREATE UNIQUE INDEX "item_units_itemId_unitId_key" ON "inventory"."item_units"("itemId", "unitId");

-- CreateIndex
CREATE INDEX "item_documents_itemId_idx" ON "inventory"."item_documents"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_organizationId_name_key" ON "inventory"."suppliers"("organizationId", "name");

-- CreateIndex
CREATE INDEX "item_suppliers_supplierId_idx" ON "inventory"."item_suppliers"("supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "item_suppliers_itemId_supplierId_key" ON "inventory"."item_suppliers"("itemId", "supplierId");

-- CreateIndex
CREATE INDEX "compatibility_itemId_idx" ON "inventory"."compatibility"("itemId");

-- CreateIndex
CREATE INDEX "compatibility_assetId_idx" ON "inventory"."compatibility"("assetId");

-- CreateIndex
CREATE INDEX "compatibility_organizationId_modelName_idx" ON "inventory"."compatibility"("organizationId", "modelName");

-- CreateIndex
CREATE INDEX "location_settings_organizationId_idx" ON "inventory"."location_settings"("organizationId");

-- CreateIndex
CREATE INDEX "batches_expiresOn_idx" ON "inventory"."batches"("expiresOn");

-- CreateIndex
CREATE UNIQUE INDEX "batches_itemId_batchNumber_key" ON "inventory"."batches"("itemId", "batchNumber");

-- CreateIndex
CREATE INDEX "balances_organizationId_locationId_idx" ON "inventory"."balances"("organizationId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "balances_itemId_locationId_batchId_key" ON "inventory"."balances"("itemId", "locationId", "batchId") NULLS NOT DISTINCT;

-- CreateIndex
CREATE UNIQUE INDEX "transactions_reversesId_key" ON "inventory"."transactions"("reversesId");

-- CreateIndex
CREATE INDEX "transactions_organizationId_occurredAt_idx" ON "inventory"."transactions"("organizationId", "occurredAt");

-- CreateIndex
CREATE INDEX "transactions_organizationId_type_occurredAt_idx" ON "inventory"."transactions"("organizationId", "type", "occurredAt");

-- CreateIndex
CREATE INDEX "transactions_organizationId_status_idx" ON "inventory"."transactions"("organizationId", "status");

-- CreateIndex
CREATE INDEX "transactions_recipientAssetId_idx" ON "inventory"."transactions"("recipientAssetId");

-- CreateIndex
CREATE INDEX "transactions_recipientEmployeeId_idx" ON "inventory"."transactions"("recipientEmployeeId");

-- CreateIndex
CREATE INDEX "transactions_recipientDepartmentId_idx" ON "inventory"."transactions"("recipientDepartmentId");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_organizationId_number_key" ON "inventory"."transactions"("organizationId", "number");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_organizationId_idempotencyKey_key" ON "inventory"."transactions"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "transaction_lines_itemId_idx" ON "inventory"."transaction_lines"("itemId");

-- CreateIndex
CREATE INDEX "transaction_lines_fromLocationId_idx" ON "inventory"."transaction_lines"("fromLocationId");

-- CreateIndex
CREATE INDEX "transaction_lines_toLocationId_idx" ON "inventory"."transaction_lines"("toLocationId");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_lines_transactionId_lineNo_key" ON "inventory"."transaction_lines"("transactionId", "lineNo");

-- CreateIndex
CREATE INDEX "transaction_documents_transactionId_idx" ON "inventory"."transaction_documents"("transactionId");

-- CreateIndex
CREATE INDEX "reorder_policies_itemId_idx" ON "inventory"."reorder_policies"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "reorder_policies_organizationId_categoryId_itemId_locationI_key" ON "inventory"."reorder_policies"("organizationId", "categoryId", "itemId", "locationId") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "inventory"."categories" ADD CONSTRAINT "categories_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "inventory"."categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."field_definitions" ADD CONSTRAINT "field_definitions_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "inventory"."categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "inventory"."categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_baseUnitId_fkey" FOREIGN KEY ("baseUnitId") REFERENCES "inventory"."units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_responsibleDepartmentId_fkey" FOREIGN KEY ("responsibleDepartmentId") REFERENCES "hr"."departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_photoFileId_fkey" FOREIGN KEY ("photoFileId") REFERENCES "hr"."stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_mergedIntoId_fkey" FOREIGN KEY ("mergedIntoId") REFERENCES "inventory"."items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."item_units" ADD CONSTRAINT "item_units_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."item_units" ADD CONSTRAINT "item_units_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "inventory"."units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."item_documents" ADD CONSTRAINT "item_documents_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."item_documents" ADD CONSTRAINT "item_documents_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "hr"."stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."item_suppliers" ADD CONSTRAINT "item_suppliers_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."item_suppliers" ADD CONSTRAINT "item_suppliers_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "inventory"."suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."compatibility" ADD CONSTRAINT "compatibility_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."compatibility" ADD CONSTRAINT "compatibility_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."location_settings" ADD CONSTRAINT "location_settings_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."batches" ADD CONSTRAINT "batches_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."balances" ADD CONSTRAINT "balances_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."balances" ADD CONSTRAINT "balances_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."balances" ADD CONSTRAINT "balances_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "inventory"."batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_recipientEmployeeId_fkey" FOREIGN KEY ("recipientEmployeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_recipientDepartmentId_fkey" FOREIGN KEY ("recipientDepartmentId") REFERENCES "hr"."departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_recipientLocationId_fkey" FOREIGN KEY ("recipientLocationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_recipientAssetId_fkey" FOREIGN KEY ("recipientAssetId") REFERENCES "assets"."assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "inventory"."suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "inventory"."transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "inventory"."transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "inventory"."batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_enteredUnitId_fkey" FOREIGN KEY ("enteredUnitId") REFERENCES "inventory"."units"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_fromLocationId_fkey" FOREIGN KEY ("fromLocationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_toLocationId_fkey" FOREIGN KEY ("toLocationId") REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_documents" ADD CONSTRAINT "transaction_documents_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "inventory"."transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."transaction_documents" ADD CONSTRAINT "transaction_documents_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "hr"."stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."reorder_policies" ADD CONSTRAINT "reorder_policies_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "inventory"."categories"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."reorder_policies" ADD CONSTRAINT "reorder_policies_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "inventory"."items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory"."reorder_policies" ADD CONSTRAINT "reorder_policies_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "core"."locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Rules the database itself keeps, as a second guard behind the stock engine.
ALTER TABLE "inventory"."balances" ADD CONSTRAINT "balances_quantities_check"
  CHECK ("onHand" >= 0 AND "reserved" >= 0 AND "reserved" <= "onHand");
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_quantity_check"
  CHECK ("quantity" > 0 AND "enteredQuantity" > 0 AND "fromReserved" >= 0 AND "fromReserved" <= "quantity");
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_location_check"
  CHECK ("fromLocationId" IS NOT NULL OR "toLocationId" IS NOT NULL);
ALTER TABLE "inventory"."transaction_lines" ADD CONSTRAINT "transaction_lines_cost_check"
  CHECK ("unitCost" IS NULL OR "unitCost" >= 0);
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_type_check"
  CHECK ("type" IN ('OPENING','RECEIPT','ISSUE','RETURN','TRANSFER','RESERVE','RELEASE','ADJUSTMENT','DAMAGED','EXPIRED','WRITE_OFF','STOCKTAKE'));
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_status_check"
  CHECK ("status" IN ('DRAFT','POSTED'));
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_recipient_check"
  CHECK ("recipientType" IS NULL OR "recipientType" IN ('EMPLOYEE','DEPARTMENT','LOCATION','ASSET','PROJECT','OTHER'));
ALTER TABLE "inventory"."items" ADD CONSTRAINT "items_status_check"
  CHECK ("status" IN ('ACTIVE','ARCHIVED'));
ALTER TABLE "inventory"."item_units" ADD CONSTRAINT "item_units_factor_check" CHECK ("factor" > 0);
ALTER TABLE "inventory"."field_definitions" ADD CONSTRAINT "field_definitions_type_check"
  CHECK ("fieldType" IN ('TEXT','NUMBER','DATE','SELECT','BOOLEAN'));
ALTER TABLE "inventory"."compatibility" ADD CONSTRAINT "compatibility_target_check"
  CHECK ("assetId" IS NOT NULL OR "modelName" IS NOT NULL);
ALTER TABLE "inventory"."categories" ADD CONSTRAINT "categories_not_own_parent" CHECK ("parentId" IS NULL OR "parentId" <> "id");
ALTER TABLE "inventory"."reorder_policies" ADD CONSTRAINT "reorder_policies_values_check"
  CHECK (COALESCE("earlyWarnAt", 0) >= 0 AND COALESCE("reorderAt", 0) >= 0 AND COALESCE("criticalAt", 0) >= 0
     AND COALESCE("minLevel", 0) >= 0 AND COALESCE("maxLevel", 0) >= 0 AND COALESCE("reorderQuantity", 0) >= 0);
ALTER TABLE "inventory"."reorder_policies" ADD CONSTRAINT "reorder_policies_scope_check"
  CHECK ("locationId" IS NULL OR "itemId" IS NOT NULL);

-- A barcode identifies one item (per organisation) when it is set.
CREATE UNIQUE INDEX "items_organizationId_barcode_key" ON "inventory"."items"("organizationId", "barcode") WHERE "barcode" IS NOT NULL;
CREATE INDEX "balances_open_idx" ON "inventory"."balances"("itemId") WHERE "onHand" > 0;

-- ── 1. Leftovers of v0.186.0 ────────────────────────────────────────────────
-- The store v0.186.0 recorded becomes a location that holds stock.
DO $$
BEGIN
  IF to_regclass('assets.consumable_stores') IS NOT NULL THEN
    EXECUTE '
      INSERT INTO "inventory"."location_settings" ("locationId", "organizationId", "holdsStock", "isDefault", "createdAt", "updatedAt")
      SELECT c."locationId", c."organizationId", true, c."isDefault", c."createdAt", CURRENT_TIMESTAMP
      FROM "assets"."consumable_stores" c
      JOIN "core"."locations" l ON l."id" = c."locationId"
      ON CONFLICT ("locationId") DO NOTHING';
  END IF;
END $$;

DROP TABLE IF EXISTS "assets"."consumable_kit_lines", "assets"."consumable_kits",
  "assets"."consumable_count_lines", "assets"."consumable_counts",
  "assets"."consumable_order_lines", "assets"."consumable_orders",
  "assets"."consumable_movements", "assets"."consumable_stock_levels",
  "assets"."consumable_stores", "assets"."consumable_fits",
  "assets"."consumable_item_suppliers", "assets"."consumable_items",
  "assets"."consumable_budgets", "assets"."consumable_categories",
  "assets"."suppliers" CASCADE;

-- Grants go with the permissions (role_permissions cascades).
DELETE FROM "core"."permissions" WHERE "code" IN ('consumables.view', 'consumables.manage');


-- ── Permissions ────────────────────────────────────────────────────────────
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, 'assets', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('inventory.view', 'See inventory: items, stock and movements'),
  ('inventory.cost.view', 'See inventory costs and stock value'),
  ('inventory.items.manage', 'Register and edit inventory items, categories, units and suppliers'),
  ('inventory.receive', 'Receive stock'),
  ('inventory.issue', 'Issue stock'),
  ('inventory.request', 'Request stock'),
  ('inventory.transfer', 'Transfer stock between locations'),
  ('inventory.adjust', 'Adjust, write off and reverse stock movements'),
  ('inventory.stocktake', 'Count stock (stocktakes)'),
  ('inventory.stocktake.approve', 'Approve stocktake corrections'),
  ('inventory.thresholds.manage', 'Set stock levels and alert thresholds'),
  ('inventory.delete', 'Archive, merge and delete inventory records'),
  ('inventory.export', 'Export inventory reports'),
  ('inventory.audit.view', 'See inventory change history'),
  ('inventory.settings', 'Change inventory settings')
) AS v(code, name)
ON CONFLICT ("code") DO NOTHING;

-- System roles that manage assets get all of inventory; roles that can see
-- the asset register can see stock; every staff login (EMPLOYEE) can ask
-- for stock; SYSTEM_ADMINISTRATOR holds every permission.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT DISTINCT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."role_permissions" have ON have."roleId" = r."id"
JOIN "core"."permissions" src ON src."id" = have."permissionId"
JOIN "core"."permissions" p
  ON (src."code" = 'assets.manage' AND p."code" LIKE 'inventory.%')
  OR (src."code" = 'assets.view' AND p."code" = 'inventory.view')
WHERE r."isSystem" = true AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" = 'inventory.request' AND p."isActive" = true
WHERE r."code" = 'EMPLOYEE' AND r."isSystem" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" LIKE 'inventory.%' AND p."isActive" = true
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
