-- Records & Governance R4b: undoable register imports and saved register views.
-- Additive and idempotent: new nullable column, two new tables.

ALTER TABLE "core"."registry_records" ADD COLUMN IF NOT EXISTS "importBatchId" TEXT;

CREATE TABLE IF NOT EXISTS "core"."registry_import_batches" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fileName" TEXT,
    "rowCount" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdByUserId" TEXT,
    "undoneAt" TIMESTAMP(3),
    "undoneByUserId" TEXT,
    "undoReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "registry_import_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "core"."registry_saved_views" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "query" TEXT NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "registry_saved_views_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "registry_import_batches_organizationId_createdAt_idx" ON "core"."registry_import_batches"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "registry_saved_views_organizationId_shared_idx" ON "core"."registry_saved_views"("organizationId", "shared");
CREATE UNIQUE INDEX IF NOT EXISTS "registry_saved_views_organizationId_userId_name_key" ON "core"."registry_saved_views"("organizationId", "userId", "name");
CREATE INDEX IF NOT EXISTS "registry_records_importBatchId_idx" ON "core"."registry_records"("importBatchId");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_records_importBatchId_fkey') THEN
    ALTER TABLE "core"."registry_records" ADD CONSTRAINT "registry_records_importBatchId_fkey" FOREIGN KEY ("importBatchId") REFERENCES "core"."registry_import_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_import_batches_organizationId_fkey') THEN
    ALTER TABLE "core"."registry_import_batches" ADD CONSTRAINT "registry_import_batches_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_saved_views_organizationId_fkey') THEN
    ALTER TABLE "core"."registry_saved_views" ADD CONSTRAINT "registry_saved_views_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
