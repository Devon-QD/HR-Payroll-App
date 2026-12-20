-- "One open per …" rules, kept by the database as well as the app
-- (database audit 2026-12-19, M5; owner approved 2026-12-20).
--
-- ADDITIVE ONLY: three new partial unique indexes. No row is changed.
-- Each "open" below is exactly the app's definition:
--   * an asset assignment is open while "returnedAt" IS NULL
--     (assign-asset.ts, manage-asset.ts "Only one open assignment per asset");
--   * an onboarding case is open while OPEN or READY, an offboarding case
--     while OPEN or CLEARED (employee-lifecycle-cases.ts, one per person).
--
-- Production had no duplicates on 2026-12-20. If another install does, its
-- index is skipped with a warning (and the app's own checks still apply)
-- rather than failing the update; the drift check would then show it.
-- Prisma cannot describe partial indexes; check-schema-drift.mjs finds these
-- by their WHERE clause and ignores them.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "assets"."asset_assignments"
    WHERE "returnedAt" IS NULL
    GROUP BY "assetId" HAVING count(*) > 1
  ) THEN
    RAISE WARNING 'asset_assignments_one_open_per_asset not created: an asset has more than one open assignment.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "asset_assignments_one_open_per_asset"
      ON "assets"."asset_assignments" ("assetId")
      WHERE "returnedAt" IS NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "hr"."employee_onboarding_cases"
    WHERE "status" IN ('OPEN', 'READY')
    GROUP BY "employeeId" HAVING count(*) > 1
  ) THEN
    RAISE WARNING 'employee_onboarding_cases_one_open_per_employee not created: a person has more than one open onboarding case.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "employee_onboarding_cases_one_open_per_employee"
      ON "hr"."employee_onboarding_cases" ("employeeId")
      WHERE "status" IN ('OPEN', 'READY');
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "hr"."employee_offboarding_cases"
    WHERE "status" IN ('OPEN', 'CLEARED')
    GROUP BY "employeeId" HAVING count(*) > 1
  ) THEN
    RAISE WARNING 'employee_offboarding_cases_one_open_per_employee not created: a person has more than one open offboarding case.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS "employee_offboarding_cases_one_open_per_employee"
      ON "hr"."employee_offboarding_cases" ("employeeId")
      WHERE "status" IN ('OPEN', 'CLEARED');
  END IF;
END $$;
