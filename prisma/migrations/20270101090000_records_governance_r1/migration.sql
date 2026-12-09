-- Records & Governance R1: reference sources and issuing authorities,
-- namespace-aware uniqueness, three status axes, reservations, recycle bin,
-- legal hold, attachments, location and branch scopes.
--
-- Additive. Existing references keep their displayed number; only derived
-- columns (namespace, normalised reference, approval/implementation status)
-- are filled in from what each row already holds. No row is deleted.

-- ---------------------------------------------------------------- authorities
-- Registry destinations become "authorities": the body a paper goes to and,
-- for external references, the body that issued them. One list, not two.
ALTER TABLE "core"."registry_destinations"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'OTHER',
  ADD COLUMN "normalization" TEXT NOT NULL DEFAULT 'STANDARD';
ALTER TABLE "core"."registry_destinations"
  ADD CONSTRAINT "registry_destinations_normalization_check"
    CHECK ("normalization" IN ('EXACT', 'STANDARD', 'IGNORE_SEPARATORS'));

-- ---------------------------------------------------------------- types
ALTER TABLE "core"."registry_reference_types"
  ADD COLUMN "issuerMode" TEXT NOT NULL DEFAULT 'INTERNAL';
ALTER TABLE "core"."registry_reference_types"
  ADD CONSTRAINT "registry_reference_types_issuer_check" CHECK ("issuerMode" IN ('INTERNAL', 'EXTERNAL'));

-- ---------------------------------------------------------------- records
ALTER TABLE "core"."registry_records"
  ADD COLUMN "referenceSource" TEXT NOT NULL DEFAULT 'GENERATED',
  ADD COLUMN "issuingAuthorityId" TEXT,
  ADD COLUMN "namespaceKey" TEXT NOT NULL DEFAULT 'INTERNAL',
  ADD COLUMN "normalizedReference" TEXT,
  ADD COLUMN "approvalStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN "implementationStatus" TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN "locationId" TEXT,
  ADD COLUMN "businessUnitId" TEXT,
  ADD COLUMN "responsibleDepartmentId" TEXT,
  ADD COLUMN "financialPeriod" TEXT,
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "customFields" JSONB,
  ADD COLUMN "retentionClass" TEXT,
  ADD COLUMN "reservedUntil" TIMESTAMP(3),
  ADD COLUMN "supersededByRecordId" TEXT,
  ADD COLUMN "legalHold" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "legalHoldReason" TEXT,
  ADD COLUMN "legalHoldAt" TIMESTAMP(3),
  ADD COLUMN "legalHoldByUserId" TEXT,
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedByUserId" TEXT,
  ADD COLUMN "deleteReason" TEXT;

-- Derived values for existing rows.
UPDATE "core"."registry_records"
   SET "referenceSource" = 'HISTORICAL'
 WHERE "issuanceStatus" = 'IMPORTED';

UPDATE "core"."registry_records"
   SET "normalizedReference" = upper(regexp_replace(btrim("referenceNumber"), '\s+', ' ', 'g'))
 WHERE "referenceNumber" IS NOT NULL;

-- The single administrative status splits into approval and implementation.
-- "adminStatus" itself is kept unchanged as history.
UPDATE "core"."registry_records" SET
  "approvalStatus" = CASE "adminStatus"
    WHEN 'DRAFT_PREPARATION' THEN 'DRAFT'
    WHEN 'READY_FOR_SUBMISSION' THEN 'DRAFT'
    WHEN 'RETURNED_FOR_CORRECTION' THEN 'DRAFT'
    WHEN 'PENDING_INTERNAL_REVIEW' THEN 'UNDER_REVIEW'
    WHEN 'INTERNALLY_CLEARED' THEN 'UNDER_REVIEW'
    WHEN 'SUBMITTED' THEN 'SUBMITTED'
    WHEN 'AWAITING_DECISION' THEN 'AWAITING_APPROVAL'
    WHEN 'DECISION_RECEIVED' THEN 'AWAITING_APPROVAL'
    WHEN 'PENDING_VERIFICATION' THEN 'AWAITING_APPROVAL'
    WHEN 'APPROVED' THEN 'APPROVED'
    WHEN 'APPROVED_WITH_CONDITIONS' THEN 'APPROVED_WITH_CONDITIONS'
    WHEN 'PARTIALLY_APPROVED' THEN 'APPROVED_WITH_CONDITIONS'
    WHEN 'REJECTED' THEN 'REJECTED'
    WHEN 'DEFERRED' THEN 'DEFERRED'
    WHEN 'WITHDRAWN' THEN 'WITHDRAWN'
    WHEN 'IMPLEMENTATION_PENDING' THEN 'APPROVED'
    WHEN 'PARTIALLY_IMPLEMENTED' THEN 'APPROVED'
    WHEN 'IMPLEMENTED' THEN 'APPROVED'
    ELSE 'NOT_REQUIRED' END,
  "implementationStatus" = CASE "adminStatus"
    WHEN 'IMPLEMENTATION_PENDING' THEN 'NOT_STARTED'
    WHEN 'PARTIALLY_IMPLEMENTED' THEN 'PARTIALLY_IMPLEMENTED'
    WHEN 'IMPLEMENTED' THEN 'COMPLETED'
    WHEN 'CLOSED' THEN 'COMPLETED'
    ELSE 'NOT_APPLICABLE' END;

-- Uniqueness moves from (organisation, displayed reference) to
-- (organisation, namespace, normalised reference): the same number may exist
-- once internally and once per external authority.
DROP INDEX IF EXISTS "core"."registry_records_organizationId_referenceNumber_key";
CREATE UNIQUE INDEX "registry_records_organizationId_namespaceKey_normalizedRefe_key"
  ON "core"."registry_records"("organizationId", "namespaceKey", "normalizedReference");
CREATE INDEX "registry_records_organizationId_normalizedReference_idx"
  ON "core"."registry_records"("organizationId", "normalizedReference");
CREATE INDEX "registry_records_organizationId_deletedAt_idx"
  ON "core"."registry_records"("organizationId", "deletedAt");
CREATE INDEX "registry_records_organizationId_issuingAuthorityId_idx"
  ON "core"."registry_records"("organizationId", "issuingAuthorityId");
CREATE INDEX "registry_records_organizationId_issuanceStatus_idx"
  ON "core"."registry_records"("organizationId", "issuanceStatus");

ALTER TABLE "core"."registry_records"
  ADD CONSTRAINT "registry_records_issuingAuthorityId_fkey" FOREIGN KEY ("issuingAuthorityId")
    REFERENCES "core"."registry_destinations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registry_records_locationId_fkey" FOREIGN KEY ("locationId")
    REFERENCES "core"."locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registry_records_businessUnitId_fkey" FOREIGN KEY ("businessUnitId")
    REFERENCES "core"."business_units"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registry_records_responsibleDepartmentId_fkey" FOREIGN KEY ("responsibleDepartmentId")
    REFERENCES "hr"."departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registry_records_supersededByRecordId_fkey" FOREIGN KEY ("supersededByRecordId")
    REFERENCES "core"."registry_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "core"."registry_records" DROP CONSTRAINT "registry_records_issuance_check";
ALTER TABLE "core"."registry_records"
  ADD CONSTRAINT "registry_records_issuance_check" CHECK ("issuanceStatus" IN
    ('DRAFT', 'RESERVED', 'LAPSED', 'ISSUED', 'REGISTERED', 'CANCELLED', 'VOIDED', 'SUPERSEDED', 'IMPORTED')),
  ADD CONSTRAINT "registry_records_source_check" CHECK ("referenceSource" IN
    ('GENERATED', 'MANUAL', 'EXTERNAL', 'HISTORICAL')),
  ADD CONSTRAINT "registry_records_approval_check" CHECK ("approvalStatus" IN
    ('NOT_REQUIRED', 'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'AWAITING_APPROVAL', 'APPROVED',
     'APPROVED_WITH_CONDITIONS', 'DEFERRED', 'REJECTED', 'WITHDRAWN', 'EXPIRED')),
  ADD CONSTRAINT "registry_records_implementation_check" CHECK ("implementationStatus" IN
    ('NOT_STARTED', 'IN_PROGRESS', 'PARTIALLY_IMPLEMENTED', 'COMPLETED', 'ON_HOLD', 'CANCELLED', 'NOT_APPLICABLE')),
  ADD CONSTRAINT "registry_records_namespace_check" CHECK (
    ("referenceSource" = 'EXTERNAL') = ("namespaceKey" LIKE 'AUTH:%')),
  ADD CONSTRAINT "registry_records_external_authority_check" CHECK (
    "referenceSource" <> 'EXTERNAL' OR "issuingAuthorityId" IS NOT NULL);

-- ---------------------------------------------------------------- issuances
ALTER TABLE "core"."number_issuances" DROP CONSTRAINT "number_issuances_status_check";
ALTER TABLE "core"."number_issuances" DROP CONSTRAINT "number_issuances_origin_check";
ALTER TABLE "core"."number_issuances"
  ADD COLUMN "reservedUntil" TIMESTAMP(3),
  ADD CONSTRAINT "number_issuances_status_check" CHECK ("status" IN
    ('RESERVED', 'LAPSED', 'ISSUED', 'CANCELLED', 'VOIDED', 'SUPERSEDED', 'IMPORTED')),
  ADD CONSTRAINT "number_issuances_origin_check" CHECK ("origin" IN ('GENERATED', 'IMPORTED', 'MANUAL'));

-- ---------------------------------------------------------------- scopes
ALTER TABLE "core"."numbering_scheme_versions" DROP CONSTRAINT "numbering_scheme_versions_scope_check";
ALTER TABLE "core"."numbering_scheme_versions"
  ADD CONSTRAINT "numbering_scheme_versions_scope_check"
    CHECK ("scope" IN ('ORGANISATION', 'DEPARTMENT', 'LOCATION', 'BRANCH'));

-- ---------------------------------------------------------------- attachments
CREATE TABLE "core"."registry_record_attachments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "label" TEXT,
    "addedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,
    "removeReason" TEXT,
    CONSTRAINT "registry_record_attachments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "registry_record_attachments_recordId_createdAt_idx"
  ON "core"."registry_record_attachments"("recordId", "createdAt");
CREATE INDEX "registry_record_attachments_organizationId_idx"
  ON "core"."registry_record_attachments"("organizationId");
ALTER TABLE "core"."registry_record_attachments"
  ADD CONSTRAINT "registry_record_attachments_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registry_record_attachments_recordId_fkey" FOREIGN KEY ("recordId")
    REFERENCES "core"."registry_records"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "registry_record_attachments_storedFileId_fkey" FOREIGN KEY ("storedFileId")
    REFERENCES "hr"."stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- guards
-- A record under legal hold can never be deleted, whatever the session says.
CREATE OR REPLACE FUNCTION "core"."registry_records_no_delete"() RETURNS trigger AS $$
BEGIN
  IF OLD."legalHold" THEN
    RAISE EXCEPTION 'Registry record % is under legal hold and cannot be deleted.', coalesce(OLD."referenceNumber", OLD."id");
  END IF;
  IF OLD."referenceNumber" IS NOT NULL AND current_setting('app.registry_delete', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'Registry record % holds an official reference and cannot be deleted.', OLD."referenceNumber";
  END IF;
  RETURN OLD;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------- permissions
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('registry.register', 'Register existing internal and external references', 'registry'),
  ('registry.reserve', 'Reserve references and generate several at once', 'registry'),
  ('registry.correct', 'Correct registered reference numbers and supersede issued references', 'registry'),
  ('registry.delete', 'Move references to the recycle bin and remove eligible mistakes', 'registry'),
  ('registry.restore', 'Restore references from the recycle bin', 'registry'),
  ('registry.legal_hold', 'Place and lift legal holds on references', 'registry'),
  ('registry.import', 'Import earlier registers', 'registry'),
  ('registry.audit.view', 'View the Registry audit history', 'registry')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- Keep what each role could already do: holders of registry.generate may
-- register and reserve; holders of registry.manage (which covered deletion,
-- import and set-up) receive the finer-grained rights that replace it.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT DISTINCT rp."roleId", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."role_permissions" rp
JOIN "core"."permissions" src ON src."id" = rp."permissionId" AND src."code" = 'registry.generate'
JOIN "core"."permissions" p ON p."code" IN ('registry.register', 'registry.reserve')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT DISTINCT rp."roleId", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."role_permissions" rp
JOIN "core"."permissions" src ON src."id" = rp."permissionId" AND src."code" = 'registry.manage'
JOIN "core"."permissions" p ON p."code" IN
  ('registry.correct', 'registry.delete', 'registry.restore', 'registry.legal_hold', 'registry.import', 'registry.audit.view')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" IN (
  'registry.register', 'registry.reserve', 'registry.correct', 'registry.delete', 'registry.restore',
  'registry.legal_hold', 'registry.import', 'registry.audit.view'
) AND p."isActive" = true
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
