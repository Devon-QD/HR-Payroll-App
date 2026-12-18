-- Leave rules: a waiting period per leave type, and recorded overrides
-- (days moved to another contract, or a waiting period waived) with the
-- reason and the authority. Additive: existing leave types keep no wait,
-- so nothing about current leave changes.
ALTER TABLE "hr"."leave_types"
    ADD COLUMN IF NOT EXISTS "waitBeforeUseMonths" INTEGER;

DO $$ BEGIN
    CREATE TYPE "hr"."LeaveOverrideKind" AS ENUM ('MOVE_TO_CONTRACT', 'WAIVE_WAITING_PERIOD');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "hr"."leave_overrides" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "kind" "hr"."LeaveOverrideKind" NOT NULL,
    "contractId" TEXT NOT NULL,
    "fromBalanceId" TEXT,
    "toBalanceId" TEXT,
    "quantity" DECIMAL(9,2),
    "takenOffSource" DECIMAL(9,2),
    "reason" TEXT NOT NULL,
    "authority" TEXT NOT NULL,
    "recordedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "leave_overrides_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "leave_overrides_organizationId_idx" ON "hr"."leave_overrides"("organizationId");
CREATE INDEX IF NOT EXISTS "leave_overrides_employeeId_createdAt_idx" ON "hr"."leave_overrides"("employeeId", "createdAt");
CREATE INDEX IF NOT EXISTS "leave_overrides_contractId_leaveTypeId_kind_idx" ON "hr"."leave_overrides"("contractId", "leaveTypeId", "kind");

DO $$ BEGIN
    ALTER TABLE "hr"."leave_overrides" ADD CONSTRAINT "leave_overrides_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE "hr"."leave_overrides" ADD CONSTRAINT "leave_overrides_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "hr"."leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
