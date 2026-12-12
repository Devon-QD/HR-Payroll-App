-- Statutory rates for 2025, so payroll can be calculated for every month from
-- January 2025 (2026 and 2027 were already loaded). Inserts only: a set is
-- added only where the organisation has no rates of that kind from before 2026,
-- and no existing row is changed.
--
-- NIS: NIBTT "Earnings Classes and Contributions from September 5, 2016"
--   (13.2%), https://nibtt.net/Contribution_Rates/cont_Sept05_2016.htm
--   In force until the 5 January 2026 schedule.
-- PAYE 2025: personal allowance 90,000; 25% to 1,000,000 of chargeable income,
--   30% above; pension, annuity and 70% of NIS up to 60,000 a year.
-- Health Surcharge: same amounts as the 2026 schedule.

INSERT INTO "payroll"."nis_earnings_classes" (
  "id", "organizationId", "classCode", "monthlyMin", "monthlyMax",
  "employeeWeeklyAmount", "employerWeeklyAmount",
  "effectiveFrom", "effectiveTo", "versionLabel", "isActive", "createdAt", "updatedAt"
)
SELECT
  md5(o."id" || c."classCode" || '2016-09-05'), o."id", c."classCode", c."monthlyMin", c."monthlyMax",
  c."employeeWeekly", c."employerWeekly",
  DATE '2016-09-05', DATE '2026-01-04', '2016–2025', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."organizations" o
CROSS JOIN (
  VALUES
    ('I', 867.00, 1472.99, 11.90, 23.80, 1.79),
    ('II', 1473.00, 1949.99, 17.40, 34.80, 2.61),
    ('III', 1950.00, 2642.99, 23.30, 46.60, 3.50),
    ('IV', 2643.00, 3292.99, 30.10, 60.20, 4.52),
    ('V', 3293.00, 4029.99, 37.20, 74.40, 5.58),
    ('VI', 4030.00, 4852.99, 45.10, 90.20, 6.77),
    ('VII', 4853.00, 5632.99, 53.20, 106.40, 7.98),
    ('VIII', 5633.00, 6456.99, 61.40, 122.80, 9.21),
    ('IX', 6457.00, 7409.99, 70.40, 140.80, 10.56),
    ('X', 7410.00, 8276.99, 79.60, 159.20, 11.94),
    ('XI', 8277.00, 9272.99, 89.10, 178.20, 13.37),
    ('XII', 9273.00, 10312.99, 99.40, 198.80, 14.91),
    ('XIII', 10313.00, 11396.99, 110.20, 220.40, 16.53),
    ('XIV', 11397.00, 12652.99, 122.10, 244.20, 18.32),
    ('XV', 12653.00, 13599.99, 133.30, 266.60, 20.00),
    ('XVI', 13600.00, NULL, 138.10, 276.20, 20.72)
) AS c("classCode", "monthlyMin", "monthlyMax", "employeeWeekly", "employerWeekly", "classZWeekly")
WHERE NOT EXISTS (
  SELECT 1 FROM "payroll"."nis_earnings_classes" n
  WHERE n."organizationId" = o."id" AND n."effectiveFrom" < DATE '2026-01-05'
);

INSERT INTO "payroll"."nis_class_z_rates" (
  "id", "organizationId", "monthlyMin", "monthlyMax", "employerWeeklyAmount",
  "effectiveFrom", "effectiveTo", "versionLabel", "notes", "isActive", "createdAt", "updatedAt"
)
SELECT
  md5(o."id" || 'class-z-' || c."monthlyMin" || '-2016-09-05'), o."id", c."monthlyMin", c."monthlyMax", c."classZWeekly",
  DATE '2016-09-05', DATE '2026-01-04', '2016–2025',
  'Official Class Z schedule effective 5 September 2016 (13.2%)', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."organizations" o
CROSS JOIN (
  VALUES
    ('I', 867.00, 1472.99, 11.90, 23.80, 1.79),
    ('II', 1473.00, 1949.99, 17.40, 34.80, 2.61),
    ('III', 1950.00, 2642.99, 23.30, 46.60, 3.50),
    ('IV', 2643.00, 3292.99, 30.10, 60.20, 4.52),
    ('V', 3293.00, 4029.99, 37.20, 74.40, 5.58),
    ('VI', 4030.00, 4852.99, 45.10, 90.20, 6.77),
    ('VII', 4853.00, 5632.99, 53.20, 106.40, 7.98),
    ('VIII', 5633.00, 6456.99, 61.40, 122.80, 9.21),
    ('IX', 6457.00, 7409.99, 70.40, 140.80, 10.56),
    ('X', 7410.00, 8276.99, 79.60, 159.20, 11.94),
    ('XI', 8277.00, 9272.99, 89.10, 178.20, 13.37),
    ('XII', 9273.00, 10312.99, 99.40, 198.80, 14.91),
    ('XIII', 10313.00, 11396.99, 110.20, 220.40, 16.53),
    ('XIV', 11397.00, 12652.99, 122.10, 244.20, 18.32),
    ('XV', 12653.00, 13599.99, 133.30, 266.60, 20.00),
    ('XVI', 13600.00, NULL, 138.10, 276.20, 20.72)
) AS c("classCode", "monthlyMin", "monthlyMax", "employeeWeekly", "employerWeekly", "classZWeekly")
WHERE NOT EXISTS (
  SELECT 1 FROM "payroll"."nis_class_z_rates" n
  WHERE n."organizationId" = o."id" AND n."effectiveFrom" < DATE '2026-01-05'
);

-- The brackets are added only to the configuration this migration creates.
WITH created AS (
  INSERT INTO "payroll"."paye_tax_configs" (
    "id", "organizationId", "countryCode", "taxYear", "currencyCode",
    "personalAllowanceAnnual", "nisDeductiblePortion", "approvedDeductionCapAnnual",
    "effectiveFrom", "effectiveTo", "versionLabel", "sourceReference", "isActive", "createdAt", "updatedAt"
  )
  SELECT
    md5(o."id" || 'paye-2025-01-01'), o."id", 'TT', 2025, 'TTD',
    90000.00, 0.7000, 60000.00,
    DATE '2025-01-01', DATE '2025-12-31', '2025',
    'Income Tax Act rates and allowances for 2025', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
  FROM "core"."organizations" o
  WHERE NOT EXISTS (
    SELECT 1 FROM "payroll"."paye_tax_configs" p
    WHERE p."organizationId" = o."id" AND p."effectiveFrom" < DATE '2026-01-01'
  )
  RETURNING "id"
)
INSERT INTO "payroll"."paye_tax_brackets" ("id", "payeTaxConfigId", "upToAmount", "ratePercent", "sortOrder")
SELECT md5(c."id" || 'bracket-' || b."sortOrder"::text), c."id", b."upToAmount", b."ratePercent", b."sortOrder"
FROM created c
CROSS JOIN (
  VALUES (1000000.00::numeric, 25.0000::numeric, 0), (NULL::numeric, 30.0000::numeric, 1)
) AS b("upToAmount", "ratePercent", "sortOrder");

INSERT INTO "payroll"."health_surcharge_configs" (
  "id", "organizationId", "higherWeeklyAmount", "lowerWeeklyAmount",
  "weeklyEarningsThreshold", "monthlyEarningsThreshold", "underAgeExempt", "seniorAgeExempt",
  "effectiveFrom", "effectiveTo", "versionLabel", "isActive", "createdAt", "updatedAt"
)
SELECT
  md5(o."id" || 'health-2025-01-01'), o."id", 8.25, 4.80, 109.00, 469.99, 16, 60,
  DATE '2025-01-01', DATE '2025-12-31', '2025', true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."organizations" o
WHERE NOT EXISTS (
  SELECT 1 FROM "payroll"."health_surcharge_configs" h
  WHERE h."organizationId" = o."id" AND h."effectiveFrom" < DATE '2026-01-01'
);
