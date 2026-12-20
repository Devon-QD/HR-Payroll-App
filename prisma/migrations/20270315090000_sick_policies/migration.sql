-- Extended sick leave, step 2: pay classes, collective agreements and sick
-- leave policies (versions, scopes, stages). Additive only: new tables and
-- one nullable column on contracts. Nothing reads the policies yet.

-- CreateEnum
CREATE TYPE "hr"."SickPolicyVersionStatus" AS ENUM ('DRAFT', 'ACTIVATED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "hr"."SickPolicyModel" AS ENUM ('STRUCTURED', 'DISCRETIONARY', 'HYBRID');

-- CreateEnum
CREATE TYPE "hr"."SickPolicyCounting" AS ENUM ('CONTINUOUS', 'CUMULATIVE');

-- CreateEnum
CREATE TYPE "hr"."SickPolicyScopeKind" AS ENUM ('EMPLOYMENT_TYPE', 'CONTRACT_TYPE', 'DEPARTMENT', 'JOB_CLASSIFICATION', 'LOCATION', 'COLLECTIVE_AGREEMENT');

-- CreateEnum
CREATE TYPE "hr"."SickStageUnit" AS ENUM ('DAYS', 'WEEKS', 'MONTHS');

-- CreateEnum
CREATE TYPE "hr"."SickStageDayBasis" AS ENUM ('WORKING', 'CALENDAR');

-- AlterTable
ALTER TABLE "hr"."employment_contracts" ADD COLUMN     "collectiveAgreementId" TEXT;

-- CreateTable
CREATE TABLE "hr"."sick_pay_classes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "colour" TEXT,
    "payPercent" DECIMAL(5,2) NOT NULL,
    "nisSupported" BOOLEAN NOT NULL DEFAULT false,
    "topUpToPercent" DECIMAL(5,2),
    "countsAsService" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sick_pay_classes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."collective_agreements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "collective_agreements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sick_policies" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sick_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sick_policy_versions" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "hr"."SickPolicyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "rank" INTEGER NOT NULL DEFAULT 0,
    "model" "hr"."SickPolicyModel" NOT NULL DEFAULT 'STRUCTURED',
    "counting" "hr"."SickPolicyCounting" NOT NULL DEFAULT 'CONTINUOUS',
    "windowMonths" INTEGER,
    "minimumServiceMonths" INTEGER,
    "maxPeriodDays" INTEGER,
    "allowedPayClassIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "officerMayChange" BOOLEAN NOT NULL DEFAULT true,
    "allowsExceptions" BOOLEAN NOT NULL DEFAULT true,
    "changeNote" TEXT,
    "effectiveFrom" DATE,
    "createdByUserId" TEXT,
    "activatedByUserId" TEXT,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sick_policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sick_policy_scopes" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "kind" "hr"."SickPolicyScopeKind" NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "sick_policy_scopes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sick_policy_stages" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "name" TEXT,
    "length" DECIMAL(7,2) NOT NULL,
    "unit" "hr"."SickStageUnit" NOT NULL DEFAULT 'DAYS',
    "dayBasis" "hr"."SickStageDayBasis" NOT NULL DEFAULT 'WORKING',
    "payClassId" TEXT NOT NULL,
    "decisionNeeded" BOOLEAN NOT NULL DEFAULT true,
    "reviewEveryDays" INTEGER,
    "documentKindIds" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "sick_policy_stages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sick_pay_classes_organizationId_isActive_idx" ON "hr"."sick_pay_classes"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "sick_pay_classes_organizationId_name_key" ON "hr"."sick_pay_classes"("organizationId", "name");

-- CreateIndex
CREATE INDEX "collective_agreements_organizationId_isActive_idx" ON "hr"."collective_agreements"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "collective_agreements_organizationId_name_key" ON "hr"."collective_agreements"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "sick_policies_organizationId_name_key" ON "hr"."sick_policies"("organizationId", "name");

-- CreateIndex
CREATE INDEX "sick_policy_versions_status_effectiveFrom_idx" ON "hr"."sick_policy_versions"("status", "effectiveFrom");

-- CreateIndex
CREATE UNIQUE INDEX "sick_policy_versions_policyId_version_key" ON "hr"."sick_policy_versions"("policyId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "sick_policy_scopes_versionId_kind_value_key" ON "hr"."sick_policy_scopes"("versionId", "kind", "value");

-- CreateIndex
CREATE INDEX "sick_policy_stages_payClassId_idx" ON "hr"."sick_policy_stages"("payClassId");

-- CreateIndex
CREATE UNIQUE INDEX "sick_policy_stages_versionId_sortOrder_key" ON "hr"."sick_policy_stages"("versionId", "sortOrder");

-- CreateIndex
CREATE INDEX "employment_contracts_collectiveAgreementId_idx" ON "hr"."employment_contracts"("collectiveAgreementId");

-- AddForeignKey
ALTER TABLE "hr"."employment_contracts" ADD CONSTRAINT "employment_contracts_collectiveAgreementId_fkey" FOREIGN KEY ("collectiveAgreementId") REFERENCES "hr"."collective_agreements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_pay_classes" ADD CONSTRAINT "sick_pay_classes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."collective_agreements" ADD CONSTRAINT "collective_agreements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_policies" ADD CONSTRAINT "sick_policies_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_policy_versions" ADD CONSTRAINT "sick_policy_versions_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "hr"."sick_policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_policy_scopes" ADD CONSTRAINT "sick_policy_scopes_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "hr"."sick_policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_policy_stages" ADD CONSTRAINT "sick_policy_stages_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "hr"."sick_policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_policy_stages" ADD CONSTRAINT "sick_policy_stages_payClassId_fkey" FOREIGN KEY ("payClassId") REFERENCES "hr"."sick_pay_classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- New organisations get the starting pay classes.
CREATE OR REPLACE FUNCTION "core"."add_organization_defaults"(org_id TEXT) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  needs_models BOOLEAN := NOT EXISTS (SELECT 1 FROM "hr"."employment_models" m WHERE m."organizationId" = org_id AND m."isSystem");
  needs_rates BOOLEAN := NOT EXISTS (SELECT 1 FROM "payroll"."pay_runs" r WHERE r."organizationId" = org_id);
BEGIN
  -- Employment models and the library of optional fields.
  INSERT INTO "hr"."employment_models"
    ("id", "organizationId", "code", "name", "description", "recordKind", "hasEndDate", "legacyContractType", "isSystem", "isActive", "sortOrder", "createdAt", "updatedAt")
  SELECT md5(org_id || ':employment_models:' || v."code"::text), org_id, v."code"::text, v."name"::text, v."description"::text, v."recordKind"::text, v."hasEndDate"::boolean, v."legacyContractType"::hr."EmploymentContractType", v."isSystem"::boolean, v."isActive"::boolean, v."sortOrder"::integer, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    ('FIXED_TERM', 'Fixed-term employment contract', 'A contract with a defined commencement and expiration date.', 'CONTRACT', true, 'FIXED_TERM', true, true, 10),
    ('PERMANENT', 'Permanent appointment', 'An appointment to an established office with no end date.', 'CONTRACT', false, 'PERMANENT', true, true, 20),
    ('TEMPORARY', 'Temporary appointment', 'A time-limited appointment to a position.', 'CONTRACT', true, 'TEMPORARY', true, true, 30),
    ('ACTING', 'Acting appointment', 'An officer acting in another (usually higher) position alongside their substantive appointment. Not paid by payroll from this record.', 'CONCURRENT', true, 'ACTING', true, true, 40),
    ('INDEFINITE', 'Indefinite employment', 'Employment with no fixed end date.', 'CONTRACT', false, 'PERMANENT', true, true, 50),
    ('OTHER_CONTRACT', 'Other contractual employment', 'Any other contractual arrangement (part-time, internship, consultancy, secondment, ...).', 'CONTRACT', true, 'OTHER', true, true, 60),
    ('CUSTOM', 'Custom employment arrangement', 'An arrangement configured entirely by the organisation.', 'CONTRACT', false, 'OTHER', true, true, 70)
  ) AS v("code", "name", "description", "recordKind", "hasEndDate", "legacyContractType", "isSystem", "isActive", "sortOrder")
  WHERE needs_models
  ON CONFLICT DO NOTHING;

  INSERT INTO "hr"."employment_field_definitions"
    ("id", "organizationId", "key", "label", "description", "fieldType", "defaultSection", "accessLevel", "reportable", "filterable", "isLibrary", "isActive", "createdAt", "updatedAt")
  SELECT md5(org_id || ':employment_field_definitions:' || v."key"::text), org_id, v."key"::text, v."label"::text, v."description"::text, v."fieldType"::text, v."defaultSection"::text, v."accessLevel"::text, v."reportable"::boolean, v."filterable"::boolean, v."isLibrary"::boolean, v."isActive"::boolean, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    ('appointment_authority', 'Appointment authority', 'The body or office that made the appointment.', 'TEXT', 'appointment', 'ALL', true, true, true, true),
    ('appointment_ref', 'Appointment reference', 'Letter or instrument of appointment reference.', 'TEXT', 'admin_refs', 'ALL', true, false, true, true),
    ('board_approval_ref', 'Board approval reference', 'Board minute or resolution approving the arrangement.', 'TEXT', 'admin_refs', 'ALL', true, false, true, true),
    ('establishment_ref', 'Establishment reference', 'Established position or establishment number.', 'TEXT', 'admin_refs', 'ALL', true, true, true, true),
    ('incremental_point', 'Incremental point', 'Current point on the salary scale (reference only).', 'TEXT', 'salary_progression', 'ALL', true, false, true, true),
    ('last_increment_date', 'Last increment date', 'Reference only.', 'DATE', 'salary_progression', 'ALL', true, false, true, true),
    ('management_authorisation_ref', 'Management authorisation reference', 'Management memorandum or authorisation reference.', 'TEXT', 'admin_refs', 'ALL', true, false, true, true),
    ('next_increment_date', 'Next increment date', 'Reference only: increments are not applied automatically.', 'DATE', 'salary_progression', 'ALL', true, true, true, true),
    ('pension_reference', 'Pension reference', 'Administrative record only.', 'TEXT', 'additional', 'ALL', true, false, true, true),
    ('pension_scheme', 'Pension scheme', 'Administrative record only. No pension estimate or eligibility is calculated.', 'TEXT', 'additional', 'ALL', true, true, true, true),
    ('personnel_file_ref', 'Personnel file reference', 'The personnel file number for this officer or employee.', 'TEXT', 'admin_refs', 'ALL', true, true, true, true),
    ('salary_scale', 'Salary scale', 'Recorded for reference. Payroll still pays the base salary on the record.', 'TEXT', 'salary_progression', 'ALL', true, true, true, true),
    ('scheduled_retirement_date', 'Scheduled retirement date', 'Recorded date only; shown as a milestone when set. Not calculated.', 'DATE', 'additional', 'ALL', true, true, true, true)
  ) AS v("key", "label", "description", "fieldType", "defaultSection", "accessLevel", "reportable", "filterable", "isLibrary", "isActive")
  WHERE needs_models
  ON CONFLICT DO NOTHING;

  INSERT INTO "core"."numbering_sequences"
    ("id", "organizationId", "sequenceCode", "prefix", "currentNumber", "minimumLength", "resetFrequency", "isActive", "version", "createdAt", "updatedAt")
  SELECT md5(org_id || ':numbering_sequences:EMPLOYMENT_RECORD'), org_id, 'EMPLOYMENT_RECORD', 'ER-',
    COALESCE((SELECT max(substring(r."internalReference" FROM '^ER-([0-9]+)$')::bigint) FROM "hr"."employment_records" r WHERE r."organizationId" = org_id), 0),
    6, 'NEVER', true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  ON CONFLICT DO NOTHING;

  -- Settings. The app already falls back to these same values; the rows make them editable.
  INSERT INTO "core"."domain_settings"
    ("id", "organizationId", "settingCode", "moduleKey", "name", "description", "dataType", "value", "isSensitive", "status", "version", "effectiveFrom", "createdAt", "updatedAt")
  SELECT md5(org_id || ':domain_settings:' || v."settingCode"::text), org_id, v."settingCode"::text, v."moduleKey"::text, v."name"::text, v."description"::text, v."dataType"::core."SettingDataType", v."value"::jsonb, v."isSensitive"::boolean, v."status"::core."ConfigurationStatus", v."version"::integer, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    ('payroll.gratuity_fallback_policy', 'payroll', 'Gratuity fallback policy', 'Used only when no dated gratuity policy (Payroll → Settings → Gratuity) covers a contract end date. Keys: formulaKind, defaultRatePercent, taxMode (NONE/FLAT/TIERED), flatTaxRatePercent, applyPersonalAllowance, minServiceMonths, taxBands [{upToAmount|null, ratePercent}]. A tiered policy with no bands raises a settings warning.', 'JSON', '{"taxMode": "TIERED", "taxBands": [{"upToAmount": 1000000, "ratePercent": 25}, {"upToAmount": null, "ratePercent": 30}], "formulaKind": "PCT_OF_TERM_EARNINGS", "minServiceMonths": null, "defaultRatePercent": 20, "flatTaxRatePercent": null, "applyPersonalAllowance": false}', false, 'ACTIVE', 1),
    ('payroll.workforce_statutory_defaults', 'payroll', 'Statutory defaults by workforce category', 'Pre-fills NEW payroll profiles per workforce category (EMPLOYEE, AGENT, BOARD, CONTRACTOR) and drives a readiness warning when a profile differs. Keys per category: exemptFromNis, exemptFromHealthSurcharge, exemptFromPaye. Existing profiles are never changed automatically.', 'JSON', '{"BOARD": {"exemptFromNis": true, "exemptFromPaye": false, "exemptFromHealthSurcharge": true}}', false, 'ACTIVE', 1),
    ('people.self_service_profile_photo', 'hr', 'Employees can change their own photo', 'When true, employees can upload, replace or remove their own profile photo from My Profile. HR (people.manage) can always change photos.', 'BOOLEAN', 'false', false, 'ACTIVE', 1),
    ('workflow.engine', 'hr', 'Workflow engine', 'Approval engine switches. leaveMode: SHADOW (legacy leave routing decides; the engine computes its route beside it for comparison) or AUTHORITATIVE (the engine routes new leave requests). remindersEnabled/escalationEnabled: background reminders then escalation for pending engine steps; reminderAfterHours, escalateAfterHours.', 'JSON', '{"leaveMode": "SHADOW", "remindersEnabled": false, "escalationEnabled": false, "escalateAfterHours": 120, "reminderAfterHours": 48}', false, 'ACTIVE', 1)
  ) AS v("settingCode", "moduleKey", "name", "description", "dataType", "value", "isSensitive", "status", "version")
  WHERE true
  ON CONFLICT DO NOTHING;

  -- Trinidad and Tobago rates, each table only when it is empty for this organisation.
  INSERT INTO "payroll"."nis_earnings_classes"
    ("id", "organizationId", "classCode", "monthlyMin", "monthlyMax", "employeeWeeklyAmount", "employerWeeklyAmount", "effectiveFrom", "effectiveTo", "versionLabel", "isActive", "createdAt", "updatedAt")
  SELECT md5(org_id || ':nis_earnings_classes:' || v."classCode"::text || ':' || v."effectiveFrom"::text), org_id, v."classCode"::text, v."monthlyMin"::numeric(14,2), v."monthlyMax"::numeric(14,2), v."employeeWeeklyAmount"::numeric(10,2), v."employerWeeklyAmount"::numeric(10,2), v."effectiveFrom"::date, v."effectiveTo"::date, v."versionLabel"::text, v."isActive"::boolean, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    ('I', 867.0, 1472.99, 11.9, 23.8, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('II', 1473.0, 1949.99, 17.4, 34.8, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('III', 1950.0, 2642.99, 23.3, 46.6, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('IV', 2643.0, 3292.99, 30.1, 60.2, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('V', 3293.0, 4029.99, 37.2, 74.4, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('VI', 4030.0, 4852.99, 45.1, 90.2, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('VII', 4853.0, 5632.99, 53.2, 106.4, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('VIII', 5633.0, 6456.99, 61.4, 122.8, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('IX', 6457.0, 7409.99, 70.4, 140.8, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('X', 7410.0, 8276.99, 79.6, 159.2, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('XI', 8277.0, 9272.99, 89.1, 178.2, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('XII', 9273.0, 10312.99, 99.4, 198.8, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('XIII', 10313.0, 11396.99, 110.2, 220.4, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('XIV', 11397.0, 12652.99, 122.1, 244.2, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('XV', 12653.0, 13599.99, 133.3, 266.6, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('XVI', 13600.0, NULL, 138.1, 276.2, '2016-09-05', '2026-01-04', '2016–2025', true),
    ('I', 867.0, 1472.99, 14.6, 29.2, '2026-01-05', NULL, '2026', true),
    ('II', 1473.0, 1949.99, 21.3, 42.6, '2026-01-05', NULL, '2026', true),
    ('III', 1950.0, 2642.99, 28.6, 57.2, '2026-01-05', NULL, '2026', true),
    ('IV', 2643.0, 3292.99, 37.0, 74.0, '2026-01-05', NULL, '2026', true),
    ('V', 3293.0, 4029.99, 45.6, 91.2, '2026-01-05', NULL, '2026', true),
    ('VI', 4030.0, 4852.99, 55.4, 110.8, '2026-01-05', NULL, '2026', true),
    ('VII', 4853.0, 5632.99, 65.3, 130.6, '2026-01-05', NULL, '2026', true),
    ('VIII', 5633.0, 6456.99, 75.3, 150.6, '2026-01-05', NULL, '2026', true),
    ('IX', 6457.0, 7409.99, 86.4, 172.8, '2026-01-05', NULL, '2026', true),
    ('X', 7410.0, 8276.99, 97.7, 195.4, '2026-01-05', NULL, '2026', true),
    ('XI', 8277.0, 9272.99, 109.4, 218.8, '2026-01-05', NULL, '2026', true),
    ('XII', 9273.0, 10312.99, 122.0, 244.0, '2026-01-05', NULL, '2026', true),
    ('XIII', 10313.0, 11396.99, 135.3, 270.6, '2026-01-05', NULL, '2026', true),
    ('XIV', 11397.0, 12652.99, 149.9, 299.8, '2026-01-05', NULL, '2026', true),
    ('XV', 12653.0, 13599.99, 163.6, 327.2, '2026-01-05', NULL, '2026', true),
    ('XVI', 13600.0, NULL, 169.5, 339.0, '2026-01-05', NULL, '2026', true),
    ('I', 867.0, 1472.99, 17.3, 34.6, '2027-01-04', NULL, '2027', true),
    ('II', 1473.0, 1949.99, 25.3, 50.6, '2027-01-04', NULL, '2027', true),
    ('III', 1950.0, 2642.99, 33.9, 67.8, '2027-01-04', NULL, '2027', true),
    ('IV', 2643.0, 3292.99, 43.8, 87.6, '2027-01-04', NULL, '2027', true),
    ('V', 3293.0, 4029.99, 54.1, 108.2, '2027-01-04', NULL, '2027', true),
    ('VI', 4030.0, 4852.99, 65.6, 131.2, '2027-01-04', NULL, '2027', true),
    ('VII', 4853.0, 5632.99, 77.4, 154.8, '2027-01-04', NULL, '2027', true),
    ('VIII', 5633.0, 6456.99, 89.3, 178.6, '2027-01-04', NULL, '2027', true),
    ('IX', 6457.0, 7409.99, 102.4, 204.8, '2027-01-04', NULL, '2027', true),
    ('X', 7410.0, 8276.99, 115.8, 231.6, '2027-01-04', NULL, '2027', true),
    ('XI', 8277.0, 9272.99, 129.6, 259.2, '2027-01-04', NULL, '2027', true),
    ('XII', 9273.0, 10312.99, 144.6, 289.2, '2027-01-04', NULL, '2027', true),
    ('XIII', 10313.0, 11396.99, 160.3, 320.6, '2027-01-04', NULL, '2027', true),
    ('XIV', 11397.0, 12652.99, 177.6, 355.2, '2027-01-04', NULL, '2027', true),
    ('XV', 12653.0, 13599.99, 193.9, 387.8, '2027-01-04', NULL, '2027', true),
    ('XVI', 13600.0, NULL, 200.8, 401.6, '2027-01-04', NULL, '2027', true)
  ) AS v("classCode", "monthlyMin", "monthlyMax", "employeeWeeklyAmount", "employerWeeklyAmount", "effectiveFrom", "effectiveTo", "versionLabel", "isActive")
  WHERE needs_rates AND NOT EXISTS (SELECT 1 FROM "payroll"."nis_earnings_classes" x WHERE x."organizationId" = org_id)
  ON CONFLICT DO NOTHING;

  INSERT INTO "payroll"."nis_class_z_rates"
    ("id", "organizationId", "monthlyMin", "monthlyMax", "employerWeeklyAmount", "effectiveFrom", "effectiveTo", "versionLabel", "notes", "isActive", "createdAt", "updatedAt")
  SELECT md5(org_id || ':nis_class_z_rates:' || v."monthlyMin"::text || ':' || v."effectiveFrom"::text), org_id, v."monthlyMin"::numeric(14,2), v."monthlyMax"::numeric(14,2), v."employerWeeklyAmount"::numeric(10,2), v."effectiveFrom"::date, v."effectiveTo"::date, v."versionLabel"::text, v."notes"::text, v."isActive"::boolean, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    (867.0, 1472.99, 1.79, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (1473.0, 1949.99, 2.61, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (1950.0, 2642.99, 3.5, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (2643.0, 3292.99, 4.52, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (3293.0, 4029.99, 5.58, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (4030.0, 4852.99, 6.77, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (4853.0, 5632.99, 7.98, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (5633.0, 6456.99, 9.21, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (6457.0, 7409.99, 10.56, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (7410.0, 8276.99, 11.94, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (8277.0, 9272.99, 13.37, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (9273.0, 10312.99, 14.91, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (10313.0, 11396.99, 16.53, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (11397.0, 12652.99, 18.32, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (12653.0, 13599.99, 20.0, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (13600.0, NULL, 20.72, '2016-09-05', '2026-01-04', '2016–2025', 'Official Class Z schedule effective 5 September 2016 (13.2%)', true),
    (867.0, 1472.99, 2.2, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (1473.0, 1949.99, 3.2, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (1950.0, 2642.99, 4.3, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (2643.0, 3292.99, 5.56, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (3293.0, 4029.99, 6.84, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (4030.0, 4852.99, 8.32, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (4853.0, 5632.99, 9.8, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (5633.0, 6456.99, 11.3, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (6457.0, 7409.99, 12.96, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (7410.0, 8276.99, 14.66, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (8277.0, 9272.99, 16.42, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (9273.0, 10312.99, 18.3, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (10313.0, 11396.99, 20.3, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (11397.0, 12652.99, 22.49, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (12653.0, 13599.99, 24.55, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (13600.0, NULL, 25.43, '2026-01-05', NULL, '2026', 'Initial Class Z schedule effective 5 January 2026', true),
    (867.0, 1472.99, 2.6, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (1473.0, 1949.99, 3.8, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (1950.0, 2642.99, 5.09, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (2643.0, 3292.99, 6.58, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (3293.0, 4029.99, 8.12, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (4030.0, 4852.99, 9.85, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (4853.0, 5632.99, 11.61, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (5633.0, 6456.99, 13.4, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (6457.0, 7409.99, 15.36, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (7410.0, 8276.99, 17.37, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (8277.0, 9272.99, 19.45, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (9273.0, 10312.99, 21.69, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (10313.0, 11396.99, 24.05, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (11397.0, 12652.99, 26.65, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (12653.0, 13599.99, 29.09, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true),
    (13600.0, NULL, 30.13, '2027-01-04', NULL, '2027', 'Official Class Z schedule effective 4 January 2027 (19.2%)', true)
  ) AS v("monthlyMin", "monthlyMax", "employerWeeklyAmount", "effectiveFrom", "effectiveTo", "versionLabel", "notes", "isActive")
  WHERE needs_rates AND NOT EXISTS (SELECT 1 FROM "payroll"."nis_class_z_rates" x WHERE x."organizationId" = org_id)
  ON CONFLICT DO NOTHING;

  INSERT INTO "payroll"."nis_eligibility_configs"
    ("id", "organizationId", "fullRetirementAge", "earlyRetirementAge", "effectiveFrom", "versionLabel", "notes", "isActive", "createdAt", "updatedAt")
  SELECT md5(org_id || ':nis_eligibility_configs:' || v."effectiveFrom"::text), org_id, v."fullRetirementAge"::integer, v."earlyRetirementAge"::integer, v."effectiveFrom"::date, v."versionLabel"::text, v."notes"::text, v."isActive"::boolean, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    (65, 60, '2026-01-05', '2026', 'Default T&T NIS Class Z age thresholds', true)
  ) AS v("fullRetirementAge", "earlyRetirementAge", "effectiveFrom", "versionLabel", "notes", "isActive")
  WHERE needs_rates AND NOT EXISTS (SELECT 1 FROM "payroll"."nis_eligibility_configs" x WHERE x."organizationId" = org_id)
  ON CONFLICT DO NOTHING;

  INSERT INTO "payroll"."health_surcharge_configs"
    ("id", "organizationId", "higherWeeklyAmount", "lowerWeeklyAmount", "weeklyEarningsThreshold", "monthlyEarningsThreshold", "underAgeExempt", "seniorAgeExempt", "effectiveFrom", "effectiveTo", "versionLabel", "isActive", "createdAt", "updatedAt")
  SELECT md5(org_id || ':health_surcharge_configs:' || v."effectiveFrom"::text), org_id, v."higherWeeklyAmount"::numeric(10,2), v."lowerWeeklyAmount"::numeric(10,2), v."weeklyEarningsThreshold"::numeric(14,2), v."monthlyEarningsThreshold"::numeric(14,2), v."underAgeExempt"::integer, v."seniorAgeExempt"::integer, v."effectiveFrom"::date, v."effectiveTo"::date, v."versionLabel"::text, v."isActive"::boolean, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    (8.25, 4.8, 109.0, 469.99, 16, 60, '2025-01-01', '2025-12-31', '2025', true),
    (8.25, 4.8, 109.0, 469.99, 16, 60, '2026-01-01', NULL, '2026', true)
  ) AS v("higherWeeklyAmount", "lowerWeeklyAmount", "weeklyEarningsThreshold", "monthlyEarningsThreshold", "underAgeExempt", "seniorAgeExempt", "effectiveFrom", "effectiveTo", "versionLabel", "isActive")
  WHERE needs_rates AND NOT EXISTS (SELECT 1 FROM "payroll"."health_surcharge_configs" x WHERE x."organizationId" = org_id)
  ON CONFLICT DO NOTHING;

  WITH added AS (
    INSERT INTO "payroll"."paye_tax_configs"
      ("id", "organizationId", "personalAllowanceAnnual", "nisDeductiblePortion", "approvedDeductionCapAnnual", "effectiveFrom", "effectiveTo", "versionLabel", "isActive", "countryCode", "taxYear", "currencyCode", "sourceReference", "createdAt", "updatedAt")
    SELECT md5(org_id || ':paye_tax_configs:' || v."effectiveFrom"::text), org_id, v."personalAllowanceAnnual"::numeric(14,2), v."nisDeductiblePortion"::numeric(5,4), v."approvedDeductionCapAnnual"::numeric(14,2), v."effectiveFrom"::date, v."effectiveTo"::date, v."versionLabel"::text, v."isActive"::boolean, v."countryCode"::text, v."taxYear"::integer, v."currencyCode"::text, v."sourceReference"::text, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM (VALUES
      (90000.0, 0.7, 60000.0, '2025-01-01', '2025-12-31', '2025', true, 'TT', 2025, 'TTD', 'Income Tax Act rates and allowances for 2025'),
      (90000.0, 0.7, 60000.0, '2026-01-01', NULL, '2026', true, 'TT', 2026, 'TTD', NULL)
    ) AS v("personalAllowanceAnnual", "nisDeductiblePortion", "approvedDeductionCapAnnual", "effectiveFrom", "effectiveTo", "versionLabel", "isActive", "countryCode", "taxYear", "currencyCode", "sourceReference")
    WHERE needs_rates AND NOT EXISTS (SELECT 1 FROM "payroll"."paye_tax_configs" x WHERE x."organizationId" = org_id)
    ON CONFLICT DO NOTHING
    RETURNING "id"
  )
  INSERT INTO "payroll"."paye_tax_brackets" ("id", "payeTaxConfigId", "upToAmount", "ratePercent", "sortOrder")
  SELECT md5(added."id" || ':bracket:' || b.sort_order::text), added."id", b.up_to, b.rate, b.sort_order
  FROM added
  CROSS JOIN (VALUES (1000000.00::numeric, 25.0000::numeric, 0), (NULL::numeric, 30.0000::numeric, 1)) AS b(up_to, rate, sort_order);

  -- Kinds of supporting document for leave (20270314090000).
  INSERT INTO "hr"."leave_document_kinds" ("id", "organizationId", "name", "description", "sortOrder", "isActive", "createdAt", "updatedAt")
  SELECT md5(org_id || ':leave_document_kinds:' || v."name"::text), org_id, v."name"::text, v."description"::text, v."sortOrder"::integer, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    ('Medical certificate', 'From a doctor, for the first days of an illness.', 10),
    ('Continuing medical certificate', 'For an illness that carries on past the first certificate.', 20),
    ('Fitness to work certificate', 'Confirms the person is fit to return.', 30),
    ('Other supporting document', 'Anything else the leave needs.', 90)
  ) AS v("name", "description", "sortOrder")
  ON CONFLICT DO NOTHING;
  -- How extended sick days are paid (20270315090000). Starting rows; editable.
  INSERT INTO "hr"."sick_pay_classes" ("id", "organizationId", "name", "colour", "payPercent", "nisSupported", "topUpToPercent", "countsAsService", "sortOrder", "isActive", "createdAt", "updatedAt")
  SELECT md5(org_id || ':sick_pay_classes:' || v."name"::text), org_id, v."name"::text, v."colour"::text, v."payPercent"::numeric, v."nis"::boolean, v."topUp"::numeric, true, v."sortOrder"::integer, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM (VALUES
    ('Full pay', '#16a34a', 100, false, NULL, 10),
    ('Half pay', '#d97706', 50, false, NULL, 20),
    ('No pay', '#dc2626', 0, false, NULL, 30),
    ('NIS + top-up to full pay', '#2563eb', 0, true, 100, 40)
  ) AS v("name", "colour", "payPercent", "nis", "topUp", "sortOrder")
  ON CONFLICT DO NOTHING;
END;
$$;

-- Organisations already set up: only the pay classes (nothing else the
-- function adds is touched here).
INSERT INTO "hr"."sick_pay_classes" ("id", "organizationId", "name", "colour", "payPercent", "nisSupported", "topUpToPercent", "countsAsService", "sortOrder", "isActive", "createdAt", "updatedAt")
SELECT md5(o."id" || ':sick_pay_classes:' || v."name"::text), o."id", v."name"::text, v."colour"::text, v."payPercent"::numeric, v."nis"::boolean, v."topUp"::numeric, true, v."sortOrder"::integer, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."organizations" o
CROSS JOIN (VALUES
  ('Full pay', '#16a34a', 100, false, NULL, 10),
  ('Half pay', '#d97706', 50, false, NULL, 20),
  ('No pay', '#dc2626', 0, false, NULL, 30),
  ('NIS + top-up to full pay', '#2563eb', 0, true, 100, 40)
) AS v("name", "colour", "payPercent", "nis", "topUp", "sortOrder")
ON CONFLICT DO NOTHING;
