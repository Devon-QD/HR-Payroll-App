-- Probation decisions: confirm, extend or do not continue, with the authority
-- (Note, Board decision, letter) for it. Additive: one new table. No existing
-- rows are changed.
CREATE TABLE IF NOT EXISTS "hr"."employment_probation_decisions" (
  "id" TEXT NOT NULL,
  "contractId" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "decidedOn" DATE NOT NULL,
  "previousProbationEndDate" DATE,
  "newProbationEndDate" DATE,
  "lastWorkingDay" DATE,
  "reason" TEXT,
  "authorityType" TEXT,
  "authorityNumber" TEXT,
  "authorityDate" DATE,
  "registryRecordId" TEXT,
  "decidedByUserId" TEXT,
  "appliedAt" TIMESTAMP(3),
  "voidedAt" TIMESTAMP(3),
  "voidedByUserId" TEXT,
  "voidReason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "employment_probation_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employment_probation_decisions_outcome_check" CHECK ("outcome" IN ('CONFIRM', 'EXTEND', 'END')),
  CONSTRAINT "employment_probation_decisions_contractId_fkey" FOREIGN KEY ("contractId")
    REFERENCES "hr"."employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "employment_probation_decisions_registryRecordId_fkey" FOREIGN KEY ("registryRecordId")
    REFERENCES "core"."registry_records"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "employment_probation_decisions_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId")
    REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "employment_probation_decisions_voidedByUserId_fkey" FOREIGN KEY ("voidedByUserId")
    REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "employment_probation_decisions_contractId_createdAt_idx"
  ON "hr"."employment_probation_decisions"("contractId", "createdAt");
CREATE INDEX IF NOT EXISTS "employment_probation_decisions_outcome_appliedAt_lastWorkin_idx"
  ON "hr"."employment_probation_decisions"("outcome", "appliedAt", "lastWorkingDay");
CREATE INDEX IF NOT EXISTS "employment_probation_decisions_registryRecordId_idx"
  ON "hr"."employment_probation_decisions"("registryRecordId");

-- A contract has at most one live final decision (confirm or do not continue).
CREATE UNIQUE INDEX IF NOT EXISTS "employment_probation_decisions_one_final"
  ON "hr"."employment_probation_decisions"("contractId")
  WHERE "voidedAt" IS NULL AND "outcome" IN ('CONFIRM', 'END');
