-- Seed official T&T NIS employed schedule effective 4 January 2027 (19.2%).
-- Source: NIBTT NISContributions20270104.pdf / Finance Act 2025 Table A11.
-- Earnings class bands I–XVI match 2026; EE/ER weekly amounts and Class Z rise with the rate.
-- Leaves the 2026-01-05 schedule intact for periods before 2027-01-04.

INSERT INTO "payroll"."nis_earnings_classes" (
  "id",
  "organizationId",
  "classCode",
  "monthlyMin",
  "monthlyMax",
  "employeeWeeklyAmount",
  "employerWeeklyAmount",
  "effectiveFrom",
  "effectiveTo",
  "versionLabel",
  "isActive",
  "createdAt",
  "updatedAt"
)
SELECT
  md5(o."id" || c."classCode" || '2027-01-04'),
  o."id",
  c."classCode",
  c."monthlyMin",
  c."monthlyMax",
  c."employeeWeeklyAmount",
  c."employerWeeklyAmount",
  DATE '2027-01-04',
  NULL,
  '2027',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."organizations" o
CROSS JOIN (
  VALUES
    ('I',    867.00,    1472.99,  17.30,  34.60),
    ('II',  1473.00,    1949.99,  25.30,  50.60),
    ('III', 1950.00,    2642.99,  33.90,  67.80),
    ('IV',  2643.00,    3292.99,  43.80,  87.60),
    ('V',   3293.00,    4029.99,  54.10, 108.20),
    ('VI',  4030.00,    4852.99,  65.60, 131.20),
    ('VII', 4853.00,    5632.99,  77.40, 154.80),
    ('VIII',5633.00,    6456.99,  89.30, 178.60),
    ('IX',  6457.00,    7409.99, 102.40, 204.80),
    ('X',   7410.00,    8276.99, 115.80, 231.60),
    ('XI',  8277.00,    9272.99, 129.60, 259.20),
    ('XII', 9273.00,   10312.99, 144.60, 289.20),
    ('XIII',10313.00,  11396.99, 160.30, 320.60),
    ('XIV', 11397.00,  12652.99, 177.60, 355.20),
    ('XV',  12653.00,  13599.99, 193.90, 387.80),
    ('XVI', 13600.00,  NULL,     200.80, 401.60)
) AS c("classCode", "monthlyMin", "monthlyMax", "employeeWeeklyAmount", "employerWeeklyAmount")
WHERE NOT EXISTS (
  SELECT 1
  FROM "payroll"."nis_earnings_classes" n
  WHERE n."organizationId" = o."id"
    AND n."effectiveFrom" = DATE '2027-01-04'
);

INSERT INTO "payroll"."nis_class_z_rates" (
  "id",
  "organizationId",
  "monthlyMin",
  "monthlyMax",
  "employerWeeklyAmount",
  "effectiveFrom",
  "effectiveTo",
  "versionLabel",
  "notes",
  "isActive",
  "createdAt",
  "updatedAt"
)
SELECT
  md5(o."id" || 'class-z-' || c."monthlyMin" || '-2027-01-04'),
  o."id",
  c."monthlyMin",
  c."monthlyMax",
  c."employerWeeklyAmount",
  DATE '2027-01-04',
  NULL,
  '2027',
  'Official Class Z schedule effective 4 January 2027 (19.2%)',
  true,
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "core"."organizations" o
CROSS JOIN (
  VALUES
    (867.00,    1472.99,  2.60),
    (1473.00,   1949.99,  3.80),
    (1950.00,   2642.99,  5.09),
    (2643.00,   3292.99,  6.58),
    (3293.00,   4029.99,  8.12),
    (4030.00,   4852.99,  9.85),
    (4853.00,   5632.99, 11.61),
    (5633.00,   6456.99, 13.40),
    (6457.00,   7409.99, 15.36),
    (7410.00,   8276.99, 17.37),
    (8277.00,   9272.99, 19.45),
    (9273.00,  10312.99, 21.69),
    (10313.00, 11396.99, 24.05),
    (11397.00, 12652.99, 26.65),
    (12653.00, 13599.99, 29.09),
    (13600.00, NULL,     30.13)
) AS c("monthlyMin", "monthlyMax", "employerWeeklyAmount")
ON CONFLICT DO NOTHING;
