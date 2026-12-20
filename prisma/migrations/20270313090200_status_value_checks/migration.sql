-- Allowed values for status-like text columns (database audit 2026-12-19,
-- L2; owner approved 2026-12-20).
--
-- ADDITIVE ONLY: CHECK constraints added NOT VALID, so rows already stored
-- are not checked or changed; only new and changed rows must use a listed
-- value. Each list is every value the app writes, taken from the code named
-- beside it. A later release that adds a value must widen the constraint in
-- the same migration. Prisma does not model CHECK constraints and
-- `prisma migrate diff` does not emit them, so schema drift is unaffected.
-- Safe to re-run: each constraint is added only if it is not there yet.

-- hr.exit_asset_items.state: ExitItemState, src/modules/assets/lib/exit-assets.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'exit_asset_items_state_check' AND conrelid = '"hr"."exit_asset_items"'::regclass
  ) THEN
    ALTER TABLE "hr"."exit_asset_items"
      ADD CONSTRAINT "exit_asset_items_state_check"
      CHECK ("state" IN ('OPEN', 'CHECKING', 'MISSING', 'CLEARED', 'EXCEPTION')) NOT VALID;
  END IF;
END $$;

-- hr.exit_asset_items.exceptionKind: EXCEPTION_KINDS, src/modules/assets/lib/exit-assets.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'exit_asset_items_exceptionKind_check' AND conrelid = '"hr"."exit_asset_items"'::regclass
  ) THEN
    ALTER TABLE "hr"."exit_asset_items"
      ADD CONSTRAINT "exit_asset_items_exceptionKind_check"
      CHECK ("exceptionKind" IS NULL OR "exceptionKind" IN ('KEEPS', 'MISSING', 'DAMAGED', 'DISPUTED', 'OTHER')) NOT VALID;
  END IF;
END $$;

-- payroll.gratuity_policies.partMonthBasis: parseGratuityPartMonthBasis, src/modules/payroll/lib/calculate-gratuity.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'gratuity_policies_partMonthBasis_check' AND conrelid = '"payroll"."gratuity_policies"'::regclass
  ) THEN
    ALTER TABLE "payroll"."gratuity_policies"
      ADD CONSTRAINT "gratuity_policies_partMonthBasis_check"
      CHECK ("partMonthBasis" IN ('WHOLE_MONTH', 'BY_DAYS')) NOT VALID;
  END IF;
END $$;

-- hr.performance_appraisals.queryOutcome: checkQueryAnswer, src/modules/appraisals/lib/appraisal-flow.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'performance_appraisals_queryOutcome_check' AND conrelid = '"hr"."performance_appraisals"'::regclass
  ) THEN
    ALTER TABLE "hr"."performance_appraisals"
      ADD CONSTRAINT "performance_appraisals_queryOutcome_check"
      CHECK ("queryOutcome" IS NULL OR "queryOutcome" IN ('ADJUSTED', 'KEPT')) NOT VALID;
  END IF;
END $$;

-- hr.employment_probation_decisions.authorityType: PROBATION_AUTHORITY_TYPES, src/modules/hr/lib/probation-decision.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'employment_probation_decisions_authorityType_check' AND conrelid = '"hr"."employment_probation_decisions"'::regclass
  ) THEN
    ALTER TABLE "hr"."employment_probation_decisions"
      ADD CONSTRAINT "employment_probation_decisions_authorityType_check"
      CHECK ("authorityType" IS NULL OR "authorityType" IN ('NOTE', 'BOARD', 'LETTER', 'OTHER')) NOT VALID;
  END IF;
END $$;

-- payroll.ach_payment_batches.achType: parseFirstCitizensConfiguration, src/modules/payroll/lib/first-citizens-configuration.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ach_payment_batches_achType_check' AND conrelid = '"payroll"."ach_payment_batches"'::regclass
  ) THEN
    ALTER TABLE "payroll"."ach_payment_batches"
      ADD CONSTRAINT "ach_payment_batches_achType_check"
      CHECK ("achType" IS NULL OR "achType" IN ('PPD', 'CCD')) NOT VALID;
  END IF;
END $$;

-- payroll.ach_payment_batches.transactionType: resolveFirstCitizensBatchHeader, src/modules/payroll/lib/first-citizens-export.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'ach_payment_batches_transactionType_check' AND conrelid = '"payroll"."ach_payment_batches"'::regclass
  ) THEN
    ALTER TABLE "payroll"."ach_payment_batches"
      ADD CONSTRAINT "ach_payment_batches_transactionType_check"
      CHECK ("transactionType" IS NULL OR "transactionType" IN ('Credit', 'Debit')) NOT VALID;
  END IF;
END $$;

-- core.registry_records.adminStatus: ADMIN_STATUSES, src/modules/registry/lib/registry-rules.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'registry_records_adminStatus_check' AND conrelid = '"core"."registry_records"'::regclass
  ) THEN
    ALTER TABLE "core"."registry_records"
      ADD CONSTRAINT "registry_records_adminStatus_check"
      CHECK ("adminStatus" IN ('ISSUED', 'DRAFT_PREPARATION', 'READY_FOR_SUBMISSION', 'PENDING_INTERNAL_REVIEW', 'RETURNED_FOR_CORRECTION', 'INTERNALLY_CLEARED', 'SUBMITTED', 'AWAITING_DECISION', 'DECISION_RECEIVED', 'PENDING_VERIFICATION', 'APPROVED', 'APPROVED_WITH_CONDITIONS', 'PARTIALLY_APPROVED', 'REJECTED', 'DEFERRED', 'WITHDRAWN', 'IMPLEMENTATION_PENDING', 'PARTIALLY_IMPLEMENTED', 'IMPLEMENTED', 'CLOSED')) NOT VALID;
  END IF;
END $$;

-- core.signing_authorities.holderType: AuthorityInput, src/modules/governance/services/authority-setup.ts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'signing_authorities_holderType_check' AND conrelid = '"core"."signing_authorities"'::regclass
  ) THEN
    ALTER TABLE "core"."signing_authorities"
      ADD CONSTRAINT "signing_authorities_holderType_check"
      CHECK ("holderType" IN ('POSITION', 'USER', 'GROUP')) NOT VALID;
  END IF;
END $$;
