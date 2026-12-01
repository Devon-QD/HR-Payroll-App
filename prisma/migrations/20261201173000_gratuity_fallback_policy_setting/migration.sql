-- Gratuity fallback policy as an explicit, editable setting (Phase E).
-- Replaces the hard-wired TT gratuity tax-band fallback that applied when no
-- dated gratuity policy covered a contract's end date. Seeded with today's
-- values (20% of term earnings; tiered tax 25% to TTD 1,000,000, 30% above),
-- so calculations are unchanged. Editable under Administration → Settings.
--
-- INSERT-ONLY: adds the setting for organisations that don't have it yet.
-- Existing settings, gratuity policies and settlements are left unchanged.
INSERT INTO "core"."domain_settings" (
  "id", "organizationId", "settingCode", "moduleKey", "name", "description",
  "dataType", "value", "isSensitive", "status", "effectiveFrom", "version",
  "createdAt", "updatedAt"
)
SELECT
  'dset_' || substr(md5(o."id" || ':payroll.gratuity_fallback_policy'), 1, 24),
  o."id",
  'payroll.gratuity_fallback_policy',
  'payroll',
  'Gratuity fallback policy',
  'Used only when no dated gratuity policy (Payroll → Settings → Gratuity) covers a contract end date. Keys: formulaKind, defaultRatePercent, taxMode (NONE/FLAT/TIERED), flatTaxRatePercent, applyPersonalAllowance, minServiceMonths, taxBands [{upToAmount|null, ratePercent}]. A tiered policy with no bands raises a settings warning.',
  'JSON',
  '{"formulaKind": "PCT_OF_TERM_EARNINGS", "defaultRatePercent": 20, "taxMode": "TIERED", "flatTaxRatePercent": null, "applyPersonalAllowance": false, "minServiceMonths": null, "taxBands": [{"upToAmount": 1000000, "ratePercent": 25}, {"upToAmount": null, "ratePercent": 30}]}'::jsonb,
  false,
  'ACTIVE',
  CURRENT_TIMESTAMP,
  1,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."organizations" o
ON CONFLICT ("organizationId", "settingCode") DO NOTHING;
