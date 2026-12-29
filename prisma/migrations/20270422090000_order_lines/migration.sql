-- On order: a requisition line may name the stock item or say it is equipment,
-- and what arrives is recorded against it. Additive: empty columns and one new,
-- empty table. Existing requisitions are not changed.
ALTER TABLE "core"."registry_requisition_lines" ADD COLUMN "inventoryItemId" TEXT;
ALTER TABLE "core"."registry_requisition_lines" ADD COLUMN "isEquipment" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "core"."registry_requisition_lines" ADD COLUMN "closedAt" TIMESTAMP(3);
ALTER TABLE "core"."registry_requisition_lines" ADD COLUMN "closedByUserId" TEXT;
ALTER TABLE "core"."registry_requisition_lines" ADD CONSTRAINT "registry_requisition_lines_one_kind" CHECK (NOT ("isEquipment" AND "inventoryItemId" IS NOT NULL));
CREATE INDEX "registry_requisition_lines_inventoryItemId_idx" ON "core"."registry_requisition_lines"("inventoryItemId");
ALTER TABLE "core"."registry_requisition_lines" ADD CONSTRAINT "registry_requisition_lines_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "inventory"."items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "inventory"."order_receipts" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "lineId" TEXT NOT NULL,
  "quantity" DECIMAL(14,3) NOT NULL,
  "transactionId" TEXT,
  "draftId" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedByUserId" TEXT NOT NULL,
  CONSTRAINT "order_receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "order_receipts_quantity" CHECK ("quantity" > 0),
  CONSTRAINT "order_receipts_one_source" CHECK (("transactionId" IS NULL) <> ("draftId" IS NULL))
);
CREATE INDEX "order_receipts_lineId_idx" ON "inventory"."order_receipts"("lineId");
CREATE INDEX "order_receipts_transactionId_idx" ON "inventory"."order_receipts"("transactionId");
CREATE INDEX "order_receipts_draftId_idx" ON "inventory"."order_receipts"("draftId");
ALTER TABLE "inventory"."order_receipts" ADD CONSTRAINT "order_receipts_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "core"."registry_requisition_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory"."order_receipts" ADD CONSTRAINT "order_receipts_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "inventory"."transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "inventory"."order_receipts" ADD CONSTRAINT "order_receipts_draftId_fkey" FOREIGN KEY ("draftId") REFERENCES "core"."record_drafts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
