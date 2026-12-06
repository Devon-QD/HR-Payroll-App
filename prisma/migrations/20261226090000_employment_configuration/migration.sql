-- Employment configuration (configurable organisation and employment profiles).
--
-- Additive only. Creates new tables and inserts new rows; no existing row in
-- any existing table is updated or deleted. Existing contracts keep every
-- column exactly as stored. Each existing contract gets an employment record
-- row (its employment model and an internal ER- reference) beside it.
--
-- Rollback (before any new data is entered): see
-- docs/employment-config/IMPLEMENTATION-REPORT.md, "Rollback".

-- CreateTable
CREATE TABLE "hr"."employment_models" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "recordKind" TEXT NOT NULL DEFAULT 'CONTRACT',
    "hasEndDate" BOOLEAN NOT NULL DEFAULT true,
    "legacyContractType" "hr"."EmploymentContractType",
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_models_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employment_field_definitions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "helpText" TEXT,
    "fieldType" TEXT NOT NULL,
    "options" JSONB,
    "validation" JSONB,
    "defaultValue" TEXT,
    "defaultSection" TEXT NOT NULL DEFAULT 'admin_refs',
    "accessLevel" TEXT NOT NULL DEFAULT 'ALL',
    "reportable" BOOLEAN NOT NULL DEFAULT true,
    "filterable" BOOLEAN NOT NULL DEFAULT false,
    "isLibrary" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employment_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "contractId" TEXT,
    "employmentModelId" TEXT NOT NULL,
    "internalReference" TEXT NOT NULL,
    "configVersionNumber" INTEGER,
    "substantiveRecordId" TEXT,
    "status" TEXT,
    "title" TEXT,
    "positionId" TEXT,
    "departmentId" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "remunerationBasis" TEXT,
    "allowanceAmount" DECIMAL(14,2),
    "currency" TEXT,
    "notes" TEXT,
    "classificationSource" TEXT NOT NULL DEFAULT 'USER',
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "reviewReason" TEXT,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employment_field_values" (
    "id" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "fieldDefinitionId" TEXT NOT NULL,
    "valueText" TEXT,
    "valueNumber" DECIMAL(20,6),
    "valueDate" DATE,
    "valueDateTime" TIMESTAMP(3),
    "valueBoolean" BOOLEAN,
    "valueList" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "valueRefId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_field_values_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employment_config_versions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "versionNumber" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "document" JSONB NOT NULL,
    "basedOnVersionNumber" INTEGER,
    "changeClass" TEXT,
    "changeSummary" JSONB,
    "note" TEXT,
    "createdByUserId" TEXT,
    "publishedByUserId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_config_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employment_register_user_views" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_register_user_views_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employment_register_user_views_organizationId_idx" ON "hr"."employment_register_user_views"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "employment_register_user_views_userId_name_key" ON "hr"."employment_register_user_views"("userId", "name");

-- AddForeignKey
ALTER TABLE "hr"."employment_register_user_views" ADD CONSTRAINT "employment_register_user_views_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_register_user_views" ADD CONSTRAINT "employment_register_user_views_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "employment_models_organizationId_isActive_idx" ON "hr"."employment_models"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "employment_models_organizationId_code_key" ON "hr"."employment_models"("organizationId", "code");

-- CreateIndex
CREATE INDEX "employment_field_definitions_organizationId_isActive_idx" ON "hr"."employment_field_definitions"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "employment_field_definitions_organizationId_key_key" ON "hr"."employment_field_definitions"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "employment_records_contractId_key" ON "hr"."employment_records"("contractId");

-- CreateIndex
CREATE INDEX "employment_records_employeeId_idx" ON "hr"."employment_records"("employeeId");

-- CreateIndex
CREATE INDEX "employment_records_employmentModelId_idx" ON "hr"."employment_records"("employmentModelId");

-- CreateIndex
CREATE INDEX "employment_records_substantiveRecordId_idx" ON "hr"."employment_records"("substantiveRecordId");

-- CreateIndex
CREATE INDEX "employment_records_organizationId_needsReview_idx" ON "hr"."employment_records"("organizationId", "needsReview");

-- CreateIndex
CREATE UNIQUE INDEX "employment_records_organizationId_internalReference_key" ON "hr"."employment_records"("organizationId", "internalReference");

-- CreateIndex
CREATE INDEX "employment_field_values_fieldDefinitionId_valueText_idx" ON "hr"."employment_field_values"("fieldDefinitionId", "valueText");

-- CreateIndex
CREATE INDEX "employment_field_values_fieldDefinitionId_valueNumber_idx" ON "hr"."employment_field_values"("fieldDefinitionId", "valueNumber");

-- CreateIndex
CREATE INDEX "employment_field_values_fieldDefinitionId_valueDate_idx" ON "hr"."employment_field_values"("fieldDefinitionId", "valueDate");

-- CreateIndex
CREATE UNIQUE INDEX "employment_field_values_recordId_fieldDefinitionId_key" ON "hr"."employment_field_values"("recordId", "fieldDefinitionId");

-- CreateIndex
CREATE INDEX "employment_config_versions_organizationId_status_idx" ON "hr"."employment_config_versions"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "employment_config_versions_organizationId_versionNumber_key" ON "hr"."employment_config_versions"("organizationId", "versionNumber");

-- AddForeignKey
ALTER TABLE "hr"."employment_models" ADD CONSTRAINT "employment_models_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_field_definitions" ADD CONSTRAINT "employment_field_definitions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_employmentModelId_fkey" FOREIGN KEY ("employmentModelId") REFERENCES "hr"."employment_models"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_substantiveRecordId_fkey" FOREIGN KEY ("substantiveRecordId") REFERENCES "hr"."employment_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "hr"."positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "hr"."departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_field_values" ADD CONSTRAINT "employment_field_values_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "hr"."employment_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_field_values" ADD CONSTRAINT "employment_field_values_fieldDefinitionId_fkey" FOREIGN KEY ("fieldDefinitionId") REFERENCES "hr"."employment_field_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_config_versions" ADD CONSTRAINT "employment_config_versions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Guard rails the application also checks.
ALTER TABLE "hr"."employment_models" ADD CONSTRAINT "employment_models_record_kind_check"
  CHECK ("recordKind" IN ('CONTRACT', 'CONCURRENT'));
ALTER TABLE "hr"."employment_models" ADD CONSTRAINT "employment_models_code_check"
  CHECK ("code" ~ '^[A-Z][A-Z0-9_]{1,39}$');
ALTER TABLE "hr"."employment_field_definitions" ADD CONSTRAINT "employment_field_definitions_key_check"
  CHECK ("key" ~ '^[a-z][a-z0-9_]{1,47}$');
ALTER TABLE "hr"."employment_field_definitions" ADD CONSTRAINT "employment_field_definitions_access_check"
  CHECK ("accessLevel" IN ('ALL', 'REMUNERATION', 'HR_ONLY'));
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_classification_check"
  CHECK ("classificationSource" IN ('MIGRATION_INFERRED', 'USER'));
ALTER TABLE "hr"."employment_records" ADD CONSTRAINT "employment_records_not_own_substantive"
  CHECK ("substantiveRecordId" IS NULL OR "substantiveRecordId" <> "id");
ALTER TABLE "hr"."employment_config_versions" ADD CONSTRAINT "employment_config_versions_status_check"
  CHECK ("status" IN ('DRAFT', 'PUBLISHED', 'SUPERSEDED', 'DISCARDED'));
ALTER TABLE "hr"."employment_config_versions" ADD CONSTRAINT "employment_config_versions_number_check"
  CHECK (("status" = 'DRAFT' OR "status" = 'DISCARDED') OR "versionNumber" IS NOT NULL);

-- One open draft and one published configuration per organisation.
CREATE UNIQUE INDEX "employment_config_versions_one_draft"
  ON "hr"."employment_config_versions"("organizationId") WHERE "status" = 'DRAFT';
CREATE UNIQUE INDEX "employment_config_versions_one_published"
  ON "hr"."employment_config_versions"("organizationId") WHERE "status" = 'PUBLISHED';

-- 1. System employment models for every organisation (starting templates;
--    administrators may rename, disable or add models).
INSERT INTO "hr"."employment_models"
  ("id", "organizationId", "code", "name", "description", "recordKind", "hasEndDate",
   "legacyContractType", "isSystem", "isActive", "sortOrder", "createdAt", "updatedAt")
SELECT 'emod_' || substr(md5(o."id" || ':' || v.code), 1, 24), o."id", v.code, v.name, v.description,
       v.record_kind, v.has_end_date, v.legacy::"hr"."EmploymentContractType", true, true, v.sort_order,
       CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."organizations" o
CROSS JOIN (VALUES
  ('FIXED_TERM', 'Fixed-term employment contract', 'A contract with a defined commencement and expiration date.', 'CONTRACT', true, 'FIXED_TERM', 10),
  ('PERMANENT', 'Permanent appointment', 'An appointment to an established office with no end date.', 'CONTRACT', false, 'PERMANENT', 20),
  ('TEMPORARY', 'Temporary appointment', 'A time-limited appointment to a position.', 'CONTRACT', true, 'TEMPORARY', 30),
  ('ACTING', 'Acting appointment', 'An officer acting in another (usually higher) position alongside their substantive appointment. Not paid by payroll from this record.', 'CONCURRENT', true, 'ACTING', 40),
  ('INDEFINITE', 'Indefinite employment', 'Employment with no fixed end date.', 'CONTRACT', false, 'PERMANENT', 50),
  ('OTHER_CONTRACT', 'Other contractual employment', 'Any other contractual arrangement (part-time, internship, consultancy, secondment, ...).', 'CONTRACT', true, 'OTHER', 60),
  ('CUSTOM', 'Custom employment arrangement', 'An arrangement configured entirely by the organisation.', 'CONTRACT', false, 'OTHER', 70)
) AS v(code, name, description, record_kind, has_end_date, legacy, sort_order)
ON CONFLICT ("organizationId", "code") DO NOTHING;

-- 2. Reference-library fields (inactive in every layout until an
--    administrator places them; the built-in templates place some).
INSERT INTO "hr"."employment_field_definitions"
  ("id", "organizationId", "key", "label", "description", "fieldType", "defaultSection",
   "accessLevel", "reportable", "filterable", "isLibrary", "isActive", "createdAt", "updatedAt")
SELECT 'efld_' || substr(md5(o."id" || ':' || v.key), 1, 24), o."id", v.key, v.label, v.description,
       v.field_type, v.section, 'ALL', true, v.filterable, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."organizations" o
CROSS JOIN (VALUES
  ('personnel_file_ref', 'Personnel file reference', 'The personnel file number for this officer or employee.', 'TEXT', 'admin_refs', true),
  ('appointment_authority', 'Appointment authority', 'The body or office that made the appointment.', 'TEXT', 'appointment', true),
  ('appointment_ref', 'Appointment reference', 'Letter or instrument of appointment reference.', 'TEXT', 'admin_refs', false),
  ('establishment_ref', 'Establishment reference', 'Established position or establishment number.', 'TEXT', 'admin_refs', true),
  ('board_approval_ref', 'Board approval reference', 'Board minute or resolution approving the arrangement.', 'TEXT', 'admin_refs', false),
  ('management_authorisation_ref', 'Management authorisation reference', 'Management memorandum or authorisation reference.', 'TEXT', 'admin_refs', false),
  ('salary_scale', 'Salary scale', 'Recorded for reference. Payroll still pays the base salary on the record.', 'TEXT', 'salary_progression', true),
  ('incremental_point', 'Incremental point', 'Current point on the salary scale (reference only).', 'TEXT', 'salary_progression', false),
  ('next_increment_date', 'Next increment date', 'Reference only: increments are not applied automatically.', 'DATE', 'salary_progression', true),
  ('last_increment_date', 'Last increment date', 'Reference only.', 'DATE', 'salary_progression', false),
  ('pension_scheme', 'Pension scheme', 'Administrative record only. No pension estimate or eligibility is calculated.', 'TEXT', 'additional', true),
  ('pension_reference', 'Pension reference', 'Administrative record only.', 'TEXT', 'additional', false),
  ('scheduled_retirement_date', 'Scheduled retirement date', 'Recorded date only; shown as a milestone when set. Not calculated.', 'DATE', 'additional', true)
) AS v(key, label, description, field_type, section, filterable)
ON CONFLICT ("organizationId", "key") DO NOTHING;

-- 3. One employment record per existing contract. The model is inferred from
--    the stored contract type; anything that is not clearly a fixed-term or
--    temporary contract with an end date is flagged for administrative review.
--    Nothing is invented: no dates, references, scales or approvals.
INSERT INTO "hr"."employment_records"
  ("id", "organizationId", "employeeId", "contractId", "employmentModelId", "internalReference",
   "configVersionNumber", "classificationSource", "needsReview", "reviewReason", "createdAt", "updatedAt")
SELECT 'erec_' || substr(md5(c."id"), 1, 24),
       e."organizationId",
       c."employeeId",
       c."id",
       m."id",
       'ER-' || lpad((row_number() OVER (PARTITION BY e."organizationId" ORDER BY c."createdAt", c."id"))::text, 6, '0'),
       NULL,
       'MIGRATION_INFERRED',
       x.needs_review,
       x.review_reason,
       CURRENT_TIMESTAMP,
       CURRENT_TIMESTAMP
FROM "hr"."employment_contracts" c
JOIN "hr"."employees" e ON e."id" = c."employeeId"
CROSS JOIN LATERAL (
  SELECT
    CASE c."contractType"::text
      WHEN 'FIXED_TERM' THEN 'FIXED_TERM'
      WHEN 'TEMPORARY' THEN 'TEMPORARY'
      WHEN 'PERMANENT' THEN 'PERMANENT'
      ELSE 'OTHER_CONTRACT'
    END AS model_code,
    CASE
      WHEN c."contractType"::text IN ('FIXED_TERM', 'TEMPORARY') AND c."endDate" IS NOT NULL THEN false
      ELSE true
    END AS needs_review,
    CASE
      WHEN c."contractType"::text IN ('FIXED_TERM', 'TEMPORARY') AND c."endDate" IS NOT NULL THEN NULL
      WHEN c."contractType"::text IN ('FIXED_TERM', 'TEMPORARY') THEN 'Recorded as ' || lower(replace(c."contractType"::text, '_', '-')) || ' but has no end date. Confirm the employment model.'
      WHEN c."contractType"::text = 'PERMANENT' THEN 'Recorded as permanent. Confirm whether this is a permanent appointment or indefinite employment.'
      WHEN c."contractType"::text = 'ACTING' THEN 'Recorded as an acting contract. Confirm the employment model; acting appointments are now held beside the substantive record.'
      ELSE 'Recorded as ' || lower(replace(c."contractType"::text, '_', ' ')) || '. Confirm the employment model.'
    END AS review_reason
) x
JOIN "hr"."employment_models" m
  ON m."organizationId" = e."organizationId" AND m."code" = x.model_code
WHERE NOT EXISTS (
  SELECT 1 FROM "hr"."employment_records" r WHERE r."contractId" = c."id"
);

-- 4. Counter for internal employment record references (ER-000001, ...),
--    continuing after the references assigned above.
INSERT INTO "core"."numbering_sequences"
  ("id", "organizationId", "sequenceCode", "prefix", "currentNumber", "minimumLength",
   "resetFrequency", "isActive", "version", "createdAt", "updatedAt")
SELECT 'nseq_' || substr(md5(o."id" || ':EMPLOYMENT_RECORD'), 1, 24), o."id", 'EMPLOYMENT_RECORD', 'ER-',
       (SELECT count(*) FROM "hr"."employment_records" r WHERE r."organizationId" = o."id"),
       6, 'NEVER', true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."organizations" o
ON CONFLICT ("organizationId", "sequenceCode") DO NOTHING;

-- 5. Permissions (catalogue codes; see prisma/access-catalog.ts).
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('employment_config.view', 'View employment configuration', 'contracts'),
  ('employment_config.manage', 'Edit employment configuration drafts and custom fields', 'contracts'),
  ('employment_config.publish', 'Publish employment configuration', 'contracts'),
  ('contracts.remuneration.view', 'View remuneration on employment records', 'contracts')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 5a. Keep today's behaviour: every role that can see or manage contracts
--     (contracts.view, contracts.manage, or people.manage, which opens the
--     contract pages)
--     today can still see their remuneration.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT DISTINCT rp."roleId", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."role_permissions" rp
JOIN "core"."permissions" held ON held."id" = rp."permissionId" AND held."code" IN ('contracts.view', 'contracts.manage', 'people.manage')
JOIN "core"."permissions" p ON p."code" = 'contracts.remuneration.view' AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- 5b. Roles that manage contracts may view the configuration.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT DISTINCT rp."roleId", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."role_permissions" rp
JOIN "core"."permissions" held ON held."id" = rp."permissionId" AND held."code" = 'contracts.manage'
JOIN "core"."permissions" p ON p."code" = 'employment_config.view' AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- 5c. SYSTEM_ADMINISTRATOR holds an explicit grant for every permission.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" IN (
  'employment_config.view', 'employment_config.manage', 'employment_config.publish', 'contracts.remuneration.view'
) AND p."isActive" = true
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
