-- Guarded: on databases created from scratch, the lifecycle case tables do not
-- exist yet at this point (they are created by 20260719160000_hr_contract_file_spine).
-- In that case this migration is a no-op and
-- 20260719160500_lifecycle_case_enrichment_after_spine applies the same changes.
DO $guard$
BEGIN
  IF to_regclass('hr.employee_onboarding_cases') IS NULL THEN
    RETURN;
  END IF;

  EXECUTE $sql$CREATE TYPE "hr"."OnboardingCaseType" AS ENUM ('NEW_HIRE', 'REHIRE', 'CONTRACTOR', 'CONTINUING')$sql$;
  EXECUTE $sql$CREATE TYPE "hr"."OffboardingCaseReason" AS ENUM ('RESIGNATION', 'RETIREMENT', 'END_OF_CONTRACT', 'TERMINATION', 'REDUNDANCY', 'TRANSFER', 'OTHER')$sql$;
  EXECUTE $sql$ALTER TABLE "hr"."employee_onboarding_cases" ADD COLUMN "caseNumber" TEXT, ADD COLUMN "caseType" "hr"."OnboardingCaseType" NOT NULL DEFAULT 'NEW_HIRE', ADD COLUMN "ownerUserId" TEXT, ADD COLUMN "proposedStartDate" DATE, ADD COLUMN "confirmedStartDate" DATE, ADD COLUMN "cancelledAt" TIMESTAMP(3), ADD COLUMN "cancelledReason" TEXT$sql$;
  EXECUTE $sql$ALTER TABLE "hr"."employee_offboarding_cases" ADD COLUMN "caseNumber" TEXT, ADD COLUMN "reasonCode" "hr"."OffboardingCaseReason", ADD COLUMN "ownerUserId" TEXT, ADD COLUMN "lastWorkingDate" DATE, ADD COLUMN "separationDate" DATE, ADD COLUMN "cancelledAt" TIMESTAMP(3), ADD COLUMN "cancelledReason" TEXT$sql$;
  EXECUTE $sql$CREATE UNIQUE INDEX "employee_onboarding_cases_organizationId_caseNumber_key" ON "hr"."employee_onboarding_cases"("organizationId", "caseNumber")$sql$;
  EXECUTE $sql$CREATE INDEX "employee_onboarding_cases_ownerUserId_idx" ON "hr"."employee_onboarding_cases"("ownerUserId")$sql$;
  EXECUTE $sql$CREATE UNIQUE INDEX "employee_offboarding_cases_organizationId_caseNumber_key" ON "hr"."employee_offboarding_cases"("organizationId", "caseNumber")$sql$;
  EXECUTE $sql$CREATE INDEX "employee_offboarding_cases_ownerUserId_idx" ON "hr"."employee_offboarding_cases"("ownerUserId")$sql$;
  EXECUTE $sql$ALTER TABLE "hr"."employee_onboarding_cases" ADD CONSTRAINT "employee_onboarding_cases_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE$sql$;
  EXECUTE $sql$ALTER TABLE "hr"."employee_offboarding_cases" ADD CONSTRAINT "employee_offboarding_cases_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE$sql$;
END $guard$;
