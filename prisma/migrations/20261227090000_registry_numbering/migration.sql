-- Universal numbering engine and Administrative Registry.
--
-- Additive only. Adds nullable/defaulted columns to core.numbering_sequences
-- (every existing row becomes kind = 'SYSTEM' and keeps working exactly as
-- before), creates new tables, inserts permission rows and grants them to
-- SYSTEM_ADMINISTRATOR only. No existing row is updated or deleted. No
-- reference type, sequence or registry record is created: each organisation
-- configures its own, and the Registry stays off until switched on.
--
-- Rollback (before any reference is issued): see
-- docs/registry/IMPLEMENTATION-REPORT.md, "Rollback".


-- AlterTable
ALTER TABLE "core"."numbering_sequences" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "createdByUserId" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'SYSTEM',
ADD COLUMN     "name" TEXT;

-- CreateTable
CREATE TABLE "core"."numbering_scheme_versions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "pattern" TEXT NOT NULL,
    "prefix" TEXT,
    "orgCode" TEXT,
    "suffix" TEXT,
    "padding" INTEGER NOT NULL DEFAULT 3,
    "resetPolicy" TEXT NOT NULL DEFAULT 'CONTINUOUS',
    "fyStartMonth" INTEGER NOT NULL DEFAULT 1,
    "fyStartDay" INTEGER NOT NULL DEFAULT 1,
    "fyFormat" TEXT NOT NULL DEFAULT 'YYYY/YYYY',
    "scope" TEXT NOT NULL DEFAULT 'ORGANISATION',
    "startValue" INTEGER NOT NULL DEFAULT 1,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "publishedByUserId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "numbering_scheme_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."numbering_counters" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "periodKey" TEXT NOT NULL,
    "scopeKey" TEXT NOT NULL DEFAULT 'ORG',
    "lastValue" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "numbering_counters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."number_issuances" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sequenceId" TEXT NOT NULL,
    "schemeVersionId" TEXT,
    "periodKey" TEXT,
    "scopeKey" TEXT,
    "sequenceValue" BIGINT,
    "reference" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ISSUED',
    "origin" TEXT NOT NULL DEFAULT 'GENERATED',
    "idempotencyKey" TEXT,
    "registryRecordId" TEXT,
    "issuedByUserId" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "statusReason" TEXT,
    "statusChangedAt" TIMESTAMP(3),
    "statusChangedByUserId" TEXT,

    CONSTRAINT "number_issuances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."registry_reference_types" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sequenceId" TEXT,
    "defaultDestinationId" TEXT,
    "defaultCategoryId" TEXT,
    "trackingMode" TEXT NOT NULL DEFAULT 'NUMBERING_ONLY',
    "descriptionRequired" BOOLEAN NOT NULL DEFAULT true,
    "defaultConfidentiality" TEXT NOT NULL DEFAULT 'NORMAL',
    "issuingDepartmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_reference_types_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."registry_destinations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_destinations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."registry_categories" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."registry_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "referenceTypeId" TEXT NOT NULL,
    "referenceNumber" TEXT,
    "subject" TEXT NOT NULL,
    "description" TEXT,
    "departmentId" TEXT,
    "destinationId" TEXT,
    "categoryId" TEXT,
    "responsibleOfficer" TEXT,
    "recordDate" DATE,
    "confidentiality" TEXT NOT NULL DEFAULT 'NORMAL',
    "issuanceStatus" TEXT NOT NULL DEFAULT 'DRAFT',
    "adminStatus" TEXT NOT NULL DEFAULT 'ISSUED',
    "submittedAt" DATE,
    "meetingDate" DATE,
    "agendaItem" TEXT,
    "decisionDate" DATE,
    "decisionReference" TEXT,
    "minuteNumber" TEXT,
    "outcome" TEXT,
    "conditions" TEXT,
    "followUpDate" DATE,
    "estimatedAmount" DECIMAL(18,2),
    "approvedAmount" DECIMAL(18,2),
    "fundingSource" TEXT,
    "budgetReference" TEXT,
    "notes" TEXT,
    "createdByUserId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."registry_record_activities" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "message" TEXT,
    "field" TEXT,
    "previousValue" TEXT,
    "newValue" TEXT,
    "reason" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registry_record_activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "numbering_scheme_versions_organizationId_sequenceId_status_idx" ON "core"."numbering_scheme_versions"("organizationId", "sequenceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "numbering_scheme_versions_sequenceId_versionNumber_key" ON "core"."numbering_scheme_versions"("sequenceId", "versionNumber");

-- CreateIndex
CREATE INDEX "numbering_counters_organizationId_idx" ON "core"."numbering_counters"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "numbering_counters_sequenceId_periodKey_scopeKey_key" ON "core"."numbering_counters"("sequenceId", "periodKey", "scopeKey");

-- CreateIndex
CREATE UNIQUE INDEX "number_issuances_registryRecordId_key" ON "core"."number_issuances"("registryRecordId");

-- CreateIndex
CREATE INDEX "number_issuances_sequenceId_issuedAt_idx" ON "core"."number_issuances"("sequenceId", "issuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "number_issuances_organizationId_reference_key" ON "core"."number_issuances"("organizationId", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "number_issuances_organizationId_idempotencyKey_key" ON "core"."number_issuances"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "number_issuances_sequenceId_periodKey_scopeKey_sequenceValu_key" ON "core"."number_issuances"("sequenceId", "periodKey", "scopeKey", "sequenceValue");

-- CreateIndex
CREATE INDEX "registry_reference_types_organizationId_isActive_idx" ON "core"."registry_reference_types"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "registry_reference_types_organizationId_code_key" ON "core"."registry_reference_types"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "registry_destinations_organizationId_code_key" ON "core"."registry_destinations"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "registry_categories_organizationId_name_key" ON "core"."registry_categories"("organizationId", "name");

-- CreateIndex
CREATE INDEX "registry_records_organizationId_createdAt_idx" ON "core"."registry_records"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "registry_records_organizationId_referenceTypeId_createdAt_idx" ON "core"."registry_records"("organizationId", "referenceTypeId", "createdAt");

-- CreateIndex
CREATE INDEX "registry_records_organizationId_departmentId_idx" ON "core"."registry_records"("organizationId", "departmentId");

-- CreateIndex
CREATE INDEX "registry_records_organizationId_createdByUserId_idx" ON "core"."registry_records"("organizationId", "createdByUserId");

-- CreateIndex
CREATE UNIQUE INDEX "registry_records_organizationId_referenceNumber_key" ON "core"."registry_records"("organizationId", "referenceNumber");

-- CreateIndex
CREATE INDEX "registry_record_activities_recordId_createdAt_idx" ON "core"."registry_record_activities"("recordId", "createdAt");

-- AddForeignKey
ALTER TABLE "core"."numbering_scheme_versions" ADD CONSTRAINT "numbering_scheme_versions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."numbering_scheme_versions" ADD CONSTRAINT "numbering_scheme_versions_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "core"."numbering_sequences"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."numbering_counters" ADD CONSTRAINT "numbering_counters_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."numbering_counters" ADD CONSTRAINT "numbering_counters_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "core"."numbering_sequences"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."number_issuances" ADD CONSTRAINT "number_issuances_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."number_issuances" ADD CONSTRAINT "number_issuances_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "core"."numbering_sequences"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."number_issuances" ADD CONSTRAINT "number_issuances_schemeVersionId_fkey" FOREIGN KEY ("schemeVersionId") REFERENCES "core"."numbering_scheme_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."number_issuances" ADD CONSTRAINT "number_issuances_registryRecordId_fkey" FOREIGN KEY ("registryRecordId") REFERENCES "core"."registry_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_reference_types" ADD CONSTRAINT "registry_reference_types_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_reference_types" ADD CONSTRAINT "registry_reference_types_sequenceId_fkey" FOREIGN KEY ("sequenceId") REFERENCES "core"."numbering_sequences"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_reference_types" ADD CONSTRAINT "registry_reference_types_defaultDestinationId_fkey" FOREIGN KEY ("defaultDestinationId") REFERENCES "core"."registry_destinations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_reference_types" ADD CONSTRAINT "registry_reference_types_defaultCategoryId_fkey" FOREIGN KEY ("defaultCategoryId") REFERENCES "core"."registry_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_destinations" ADD CONSTRAINT "registry_destinations_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_categories" ADD CONSTRAINT "registry_categories_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_records" ADD CONSTRAINT "registry_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_records" ADD CONSTRAINT "registry_records_referenceTypeId_fkey" FOREIGN KEY ("referenceTypeId") REFERENCES "core"."registry_reference_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_records" ADD CONSTRAINT "registry_records_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "hr"."departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_records" ADD CONSTRAINT "registry_records_destinationId_fkey" FOREIGN KEY ("destinationId") REFERENCES "core"."registry_destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_records" ADD CONSTRAINT "registry_records_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "core"."registry_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_record_activities" ADD CONSTRAINT "registry_record_activities_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."registry_record_activities" ADD CONSTRAINT "registry_record_activities_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Value checks (the application validates too; these stop bad writes from
-- any other path).
ALTER TABLE "core"."numbering_sequences"
  ADD CONSTRAINT "numbering_sequences_kind_check" CHECK ("kind" IN ('SYSTEM', 'OFFICIAL'));
ALTER TABLE "core"."numbering_scheme_versions"
  ADD CONSTRAINT "numbering_scheme_versions_status_check" CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'SUPERSEDED')),
  ADD CONSTRAINT "numbering_scheme_versions_reset_check" CHECK ("resetPolicy" IN ('CONTINUOUS', 'CALENDAR_YEAR', 'FINANCIAL_YEAR', 'MONTHLY')),
  ADD CONSTRAINT "numbering_scheme_versions_scope_check" CHECK ("scope" IN ('ORGANISATION', 'DEPARTMENT')),
  ADD CONSTRAINT "numbering_scheme_versions_padding_check" CHECK ("padding" BETWEEN 1 AND 12),
  ADD CONSTRAINT "numbering_scheme_versions_start_check" CHECK ("startValue" >= 1),
  ADD CONSTRAINT "numbering_scheme_versions_fy_check" CHECK ("fyStartMonth" BETWEEN 1 AND 12 AND "fyStartDay" BETWEEN 1 AND 28);
ALTER TABLE "core"."numbering_counters"
  ADD CONSTRAINT "numbering_counters_value_check" CHECK ("lastValue" >= 0);
ALTER TABLE "core"."number_issuances"
  ADD CONSTRAINT "number_issuances_status_check" CHECK ("status" IN ('ISSUED', 'CANCELLED', 'VOIDED', 'IMPORTED')),
  ADD CONSTRAINT "number_issuances_origin_check" CHECK ("origin" IN ('GENERATED', 'IMPORTED'));
ALTER TABLE "core"."registry_reference_types"
  ADD CONSTRAINT "registry_reference_types_mode_check" CHECK ("trackingMode" IN ('NUMBERING_ONLY', 'TRACKING', 'WORKFLOW'));
ALTER TABLE "core"."registry_records"
  ADD CONSTRAINT "registry_records_issuance_check" CHECK ("issuanceStatus" IN ('DRAFT', 'ISSUED', 'CANCELLED', 'VOIDED', 'IMPORTED')),
  ADD CONSTRAINT "registry_records_confidentiality_check" CHECK ("confidentiality" IN ('NORMAL', 'CONFIDENTIAL', 'RESTRICTED'));

-- An issued reference is permanent: it can change status (cancelled,
-- voided) but can never be deleted or have its number rewritten.
CREATE OR REPLACE FUNCTION "core"."number_issuances_immutable"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Issued references cannot be deleted (%).', OLD."reference";
  END IF;
  IF NEW."reference" IS DISTINCT FROM OLD."reference"
     OR NEW."sequenceId" IS DISTINCT FROM OLD."sequenceId"
     OR NEW."sequenceValue" IS DISTINCT FROM OLD."sequenceValue"
     OR NEW."periodKey" IS DISTINCT FROM OLD."periodKey"
     OR NEW."scopeKey" IS DISTINCT FROM OLD."scopeKey"
     OR NEW."schemeVersionId" IS DISTINCT FROM OLD."schemeVersionId"
     OR NEW."organizationId" IS DISTINCT FROM OLD."organizationId"
     OR NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt"
     OR (OLD."registryRecordId" IS NOT NULL AND NEW."registryRecordId" IS DISTINCT FROM OLD."registryRecordId") THEN
    RAISE EXCEPTION 'Issued reference % cannot be rewritten.', OLD."reference";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "number_issuances_immutable"
  BEFORE UPDATE OR DELETE ON "core"."number_issuances"
  FOR EACH ROW EXECUTE FUNCTION "core"."number_issuances_immutable"();

-- Registry records behind an issued reference are archived, never deleted.
CREATE OR REPLACE FUNCTION "core"."registry_records_no_delete"() RETURNS trigger AS $$
BEGIN
  IF OLD."referenceNumber" IS NOT NULL THEN
    RAISE EXCEPTION 'Registry record % holds an official reference and cannot be deleted.', OLD."referenceNumber";
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "registry_records_no_delete"
  BEFORE DELETE ON "core"."registry_records"
  FOR EACH ROW EXECUTE FUNCTION "core"."registry_records_no_delete"();

-- Permissions.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('registry.generate', 'Generate official references and view your own', 'registry'),
  ('registry.view_department', 'View references from your own department', 'registry'),
  ('registry.view', 'View the organisation-wide register', 'registry'),
  ('registry.view_confidential', 'View confidential and restricted references', 'registry'),
  ('registry.edit', 'Edit particulars and add updates on references you can view', 'registry'),
  ('registry.cancel', 'Cancel or void issued references', 'registry'),
  ('registry.export', 'Export the register', 'registry'),
  ('registry.manage', 'Manage reference types, authorities, categories, imports and Registry settings', 'registry'),
  ('registry.numbering.manage', 'Manage official numbering sequences', 'registry')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- SYSTEM_ADMINISTRATOR holds an explicit grant for every permission. No
-- other role is granted anything: each organisation decides who issues.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" IN (
  'registry.generate', 'registry.view_department', 'registry.view', 'registry.view_confidential',
  'registry.edit', 'registry.cancel', 'registry.export', 'registry.manage', 'registry.numbering.manage'
) AND p."isActive" = true
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
