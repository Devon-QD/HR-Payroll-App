-- Statutory defaults per workforce category (Phase C, R-26).
-- Board members are paid PAYE only: new BOARD payroll profiles are pre-filled
-- as exempt from NIS and Health Surcharge, and readiness warns when a board
-- profile is not. Editable under Administration → Settings.
--
-- INSERT-ONLY: adds the setting for organisations that don't have it yet.
-- Existing settings and every existing payroll profile are left unchanged.
INSERT INTO "core"."domain_settings" (
  "id", "organizationId", "settingCode", "moduleKey", "name", "description",
  "dataType", "value", "isSensitive", "status", "effectiveFrom", "version",
  "createdAt", "updatedAt"
)
SELECT
  'dset_' || substr(md5(o."id" || ':payroll.workforce_statutory_defaults'), 1, 24),
  o."id",
  'payroll.workforce_statutory_defaults',
  'payroll',
  'Statutory defaults by workforce category',
  'Pre-fills NEW payroll profiles per workforce category (EMPLOYEE, AGENT, BOARD, CONTRACTOR) and drives a readiness warning when a profile differs. Keys per category: exemptFromNis, exemptFromHealthSurcharge, exemptFromPaye. Existing profiles are never changed automatically.',
  'JSON',
  '{"BOARD": {"exemptFromNis": true, "exemptFromHealthSurcharge": true, "exemptFromPaye": false}}'::jsonb,
  false,
  'ACTIVE',
  CURRENT_TIMESTAMP,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."organizations" o
ON CONFLICT ("organizationId", "settingCode") DO NOTHING;
