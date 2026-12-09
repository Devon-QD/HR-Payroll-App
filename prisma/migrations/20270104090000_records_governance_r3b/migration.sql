-- Records & Governance R3b: requisitions (lines) and approval steps.
-- Additive and idempotent: new tables only, plus a wider record-kind check.

CREATE TABLE IF NOT EXISTS "core"."registry_requisitions" (
    "recordId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'DIGITAL',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "requesterUserId" TEXT,
    "requesterEmployeeId" TEXT,
    "neededBy" DATE,
    "supplier" TEXT,
    "budgetCode" TEXT,
    "currency" TEXT NOT NULL DEFAULT 'TTD',
    "totalAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "round" INTEGER NOT NULL DEFAULT 0,
    "submittedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_requisitions_pkey" PRIMARY KEY ("recordId")
);

CREATE TABLE IF NOT EXISTS "core"."registry_requisition_lines" (
    "id" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit" TEXT,
    "unitPrice" DECIMAL(14,2) NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,

    CONSTRAINT "registry_requisition_lines_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "core"."registry_approval_steps" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "round" INTEGER NOT NULL,
    "sequence" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "assigneeUserId" TEXT,
    "capabilityCode" TEXT,
    "routeSource" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "activatedAt" TIMESTAMP(3),
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "registry_approval_steps_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "registry_requisitions_organizationId_status_idx" ON "core"."registry_requisitions"("organizationId", "status");

CREATE INDEX IF NOT EXISTS "registry_requisitions_requesterUserId_idx" ON "core"."registry_requisitions"("requesterUserId");

CREATE UNIQUE INDEX IF NOT EXISTS "registry_requisition_lines_recordId_lineNo_key" ON "core"."registry_requisition_lines"("recordId", "lineNo");

CREATE INDEX IF NOT EXISTS "registry_approval_steps_assigneeUserId_status_idx" ON "core"."registry_approval_steps"("assigneeUserId", "status");

CREATE INDEX IF NOT EXISTS "registry_approval_steps_organizationId_status_idx" ON "core"."registry_approval_steps"("organizationId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "registry_approval_steps_recordId_round_sequence_key" ON "core"."registry_approval_steps"("recordId", "round", "sequence");

DO $$ BEGIN
  ALTER TABLE "core"."registry_requisitions" ADD CONSTRAINT "registry_requisitions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "core"."registry_requisitions" ADD CONSTRAINT "registry_requisitions_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "core"."registry_requisition_lines" ADD CONSTRAINT "registry_requisition_lines_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_requisitions"("recordId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "core"."registry_approval_steps" ADD CONSTRAINT "registry_approval_steps_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "core"."registry_approval_steps" ADD CONSTRAINT "registry_approval_steps_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- Checks (drop-then-add so a re-run is safe).
ALTER TABLE "core"."registry_reference_types" DROP CONSTRAINT IF EXISTS "registry_reference_types_record_kind_check";
ALTER TABLE "core"."registry_reference_types" ADD CONSTRAINT "registry_reference_types_record_kind_check"
  CHECK ("recordKind" IN ('GENERAL', 'CORRESPONDENCE', 'MEETING', 'DECISION', 'SUBMISSION', 'REQUISITION'));
ALTER TABLE "core"."registry_requisitions" DROP CONSTRAINT IF EXISTS "registry_requisitions_mode_check";
ALTER TABLE "core"."registry_requisitions" ADD CONSTRAINT "registry_requisitions_mode_check" CHECK ("mode" IN ('REFERENCE_ONLY', 'DIGITAL'));
ALTER TABLE "core"."registry_requisitions" DROP CONSTRAINT IF EXISTS "registry_requisitions_status_check";
ALTER TABLE "core"."registry_requisitions" ADD CONSTRAINT "registry_requisitions_status_check"
  CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'));
ALTER TABLE "core"."registry_requisitions" DROP CONSTRAINT IF EXISTS "registry_requisitions_total_check";
ALTER TABLE "core"."registry_requisitions" ADD CONSTRAINT "registry_requisitions_total_check" CHECK ("totalAmount" >= 0);
ALTER TABLE "core"."registry_requisition_lines" DROP CONSTRAINT IF EXISTS "registry_requisition_lines_amounts_check";
ALTER TABLE "core"."registry_requisition_lines" ADD CONSTRAINT "registry_requisition_lines_amounts_check"
  CHECK ("quantity" > 0 AND "unitPrice" >= 0 AND "amount" >= 0);
ALTER TABLE "core"."registry_approval_steps" DROP CONSTRAINT IF EXISTS "registry_approval_steps_status_check";
ALTER TABLE "core"."registry_approval_steps" ADD CONSTRAINT "registry_approval_steps_status_check"
  CHECK ("status" IN ('WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'RETURNED', 'CANCELLED'));
