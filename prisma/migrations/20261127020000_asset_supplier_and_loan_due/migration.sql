-- Supplier soft fields for warranty/procurement (A2-05).
-- expectedReturnAt already exists on asset_assignments; index supports overdue loan jobs/hub (A1-07 / A2-04).

ALTER TABLE "assets"."assets"
  ADD COLUMN IF NOT EXISTS "supplierName" TEXT,
  ADD COLUMN IF NOT EXISTS "supplierRef" TEXT;

CREATE INDEX IF NOT EXISTS "asset_assignments_organizationId_expectedReturnAt_returnedAt_idx"
  ON "assets"."asset_assignments"("organizationId", "expectedReturnAt", "returnedAt");
