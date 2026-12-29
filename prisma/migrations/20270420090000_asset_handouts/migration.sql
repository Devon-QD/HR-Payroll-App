-- The counter: equipment and supplies given out on one ticket, so one Undo
-- reverses both. Additive: one new, empty table and two empty columns.
CREATE TABLE "assets"."asset_handouts" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "formKey" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdByUserId" TEXT NOT NULL,
  "before" JSONB NOT NULL,
  "undoneAt" TIMESTAMP(3),
  "undoneByUserId" TEXT,
  CONSTRAINT "asset_handouts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "asset_handouts_organizationId_formKey_key" ON "assets"."asset_handouts"("organizationId", "formKey");
CREATE INDEX "asset_handouts_organizationId_createdByUserId_createdAt_idx" ON "assets"."asset_handouts"("organizationId", "createdByUserId", "createdAt");

ALTER TABLE "assets"."asset_assignments" ADD COLUMN "handoutId" TEXT;
CREATE INDEX "asset_assignments_handoutId_idx" ON "assets"."asset_assignments"("handoutId");
ALTER TABLE "assets"."asset_assignments" ADD CONSTRAINT "asset_assignments_handoutId_fkey" FOREIGN KEY ("handoutId") REFERENCES "assets"."asset_handouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "inventory"."transactions" ADD COLUMN "handoutId" TEXT;
CREATE INDEX "transactions_handoutId_idx" ON "inventory"."transactions"("handoutId");
ALTER TABLE "inventory"."transactions" ADD CONSTRAINT "transactions_handoutId_fkey" FOREIGN KEY ("handoutId") REFERENCES "assets"."asset_handouts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
