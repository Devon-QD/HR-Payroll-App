-- PAYE for the part of 2026 that has no active schedule. Applies only where no
-- active schedule covers January 2026 (the original one was switched off).
-- Inserts only: the switched-off schedule is left as it is. It already holds
-- 1 January (one schedule per start date), so this one starts on 2 January;
-- monthly pay uses the rates on the last day of the month. It ends the day
-- before the next active schedule.
WITH created AS (
  INSERT INTO "payroll"."paye_tax_configs" (
    "id", "organizationId", "countryCode", "taxYear", "currencyCode",
    "personalAllowanceAnnual", "nisDeductiblePortion", "approvedDeductionCapAnnual",
    "effectiveFrom", "effectiveTo", "versionLabel", "sourceReference", "isActive", "createdAt", "updatedAt"
  )
  SELECT
    md5(o."id" || 'paye-2026-01-02'), o."id", 'TT', 2026, 'TTD',
    90000.00, 0.7000, 60000.00,
    DATE '2026-01-02',
    COALESCE(
      (
        SELECT MIN(n."effectiveFrom") - 1 FROM "payroll"."paye_tax_configs" n
        WHERE n."organizationId" = o."id" AND n."isActive"
          AND n."effectiveFrom" > DATE '2026-01-31' AND n."effectiveFrom" <= DATE '2026-12-31'
      ),
      DATE '2026-12-31'
    ),
    '2026', 'Income Tax Act rates and allowances for 2026', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "core"."organizations" o
  WHERE NOT EXISTS (
    SELECT 1 FROM "payroll"."paye_tax_configs" p
    WHERE p."organizationId" = o."id" AND p."isActive"
      AND p."effectiveFrom" <= DATE '2026-01-31'
      AND (p."effectiveTo" IS NULL OR p."effectiveTo" >= DATE '2026-01-02')
  )
  AND NOT EXISTS (
    SELECT 1 FROM "payroll"."paye_tax_configs" p
    WHERE p."organizationId" = o."id" AND p."effectiveFrom" = DATE '2026-01-02'
  )
  RETURNING "id"
)
INSERT INTO "payroll"."paye_tax_brackets" ("id", "payeTaxConfigId", "upToAmount", "ratePercent", "sortOrder")
SELECT md5(c."id" || 'bracket-' || b."sortOrder"::text), c."id", b."upToAmount", b."ratePercent", b."sortOrder"
FROM created c
CROSS JOIN (
  VALUES (1000000.00::numeric, 25.0000::numeric, 0), (NULL::numeric, 30.0000::numeric, 1)
) AS b("upToAmount", "ratePercent", "sortOrder");
