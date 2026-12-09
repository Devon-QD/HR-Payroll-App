-- Records & Governance R4c: financial ceilings (spend under an approved amount) and document templates.
-- Additive and idempotent: one new nullable column, two new tables.

ALTER TABLE "core"."registry_records" ADD COLUMN IF NOT EXISTS "currency" TEXT;

CREATE TABLE IF NOT EXISTS "core"."registry_expenditures" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "authorityRecordId" TEXT NOT NULL,
    "requisitionRecordId" TEXT,
    "amount" DECIMAL(14,2) NOT NULL,
    "spentOn" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "paymentReference" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RECORDED',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,
    CONSTRAINT "registry_expenditures_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "core"."registry_document_templates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "referenceTypeId" TEXT,
    "body" TEXT NOT NULL,
    "requiredFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "registry_document_templates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "registry_expenditures_organizationId_authorityRecordId_idx" ON "core"."registry_expenditures"("organizationId", "authorityRecordId");
CREATE INDEX IF NOT EXISTS "registry_expenditures_requisitionRecordId_idx" ON "core"."registry_expenditures"("requisitionRecordId");
CREATE INDEX IF NOT EXISTS "registry_document_templates_organizationId_isActive_idx" ON "core"."registry_document_templates"("organizationId", "isActive");

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_expenditures_organizationId_fkey') THEN
    ALTER TABLE "core"."registry_expenditures" ADD CONSTRAINT "registry_expenditures_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_expenditures_authorityRecordId_fkey') THEN
    ALTER TABLE "core"."registry_expenditures" ADD CONSTRAINT "registry_expenditures_authorityRecordId_fkey" FOREIGN KEY ("authorityRecordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_expenditures_requisitionRecordId_fkey') THEN
    ALTER TABLE "core"."registry_expenditures" ADD CONSTRAINT "registry_expenditures_requisitionRecordId_fkey" FOREIGN KEY ("requisitionRecordId") REFERENCES "core"."registry_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'registry_document_templates_organizationId_fkey') THEN
    ALTER TABLE "core"."registry_document_templates" ADD CONSTRAINT "registry_document_templates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
