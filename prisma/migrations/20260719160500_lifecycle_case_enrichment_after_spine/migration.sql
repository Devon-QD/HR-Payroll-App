-- Idempotent re-application of 20260719140000_lifecycle_case_enrichment for
-- databases created from scratch (where that migration ran before the tables
-- existed and was skipped). No-op on databases that already have the columns.

DO $$ BEGIN
  CREATE TYPE "hr"."OnboardingCaseType" AS ENUM ('NEW_HIRE', 'REHIRE', 'CONTRACTOR', 'CONTINUING');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE "hr"."OffboardingCaseReason" AS ENUM ('RESIGNATION', 'RETIREMENT', 'END_OF_CONTRACT', 'TERMINATION', 'REDUNDANCY', 'TRANSFER', 'OTHER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "hr"."employee_onboarding_cases"
  ADD COLUMN IF NOT EXISTS "caseNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "caseType" "hr"."OnboardingCaseType" NOT NULL DEFAULT 'NEW_HIRE',
  ADD COLUMN IF NOT EXISTS "ownerUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "proposedStartDate" DATE,
  ADD COLUMN IF NOT EXISTS "confirmedStartDate" DATE,
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelledReason" TEXT;

ALTER TABLE "hr"."employee_offboarding_cases"
  ADD COLUMN IF NOT EXISTS "caseNumber" TEXT,
  ADD COLUMN IF NOT EXISTS "reasonCode" "hr"."OffboardingCaseReason",
  ADD COLUMN IF NOT EXISTS "ownerUserId" TEXT,
  ADD COLUMN IF NOT EXISTS "lastWorkingDate" DATE,
  ADD COLUMN IF NOT EXISTS "separationDate" DATE,
  ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "cancelledReason" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "employee_onboarding_cases_organizationId_caseNumber_key" ON "hr"."employee_onboarding_cases"("organizationId", "caseNumber");
CREATE INDEX IF NOT EXISTS "employee_onboarding_cases_ownerUserId_idx" ON "hr"."employee_onboarding_cases"("ownerUserId");
CREATE UNIQUE INDEX IF NOT EXISTS "employee_offboarding_cases_organizationId_caseNumber_key" ON "hr"."employee_offboarding_cases"("organizationId", "caseNumber");
CREATE INDEX IF NOT EXISTS "employee_offboarding_cases_ownerUserId_idx" ON "hr"."employee_offboarding_cases"("ownerUserId");

DO $$ BEGIN
  ALTER TABLE "hr"."employee_onboarding_cases"
    ADD CONSTRAINT "employee_onboarding_cases_ownerUserId_fkey"
    FOREIGN KEY ("ownerUserId") REFERENCES "core"."users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "hr"."employee_offboarding_cases"
    ADD CONSTRAINT "employee_offboarding_cases_ownerUserId_fkey"
    FOREIGN KEY ("ownerUserId") REFERENCES "core"."users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
