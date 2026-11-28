-- A3-06: ESS acknowledge receipt / report damage (own assigned assets only).

ALTER TABLE "assets"."asset_assignments"
  ADD COLUMN IF NOT EXISTS "receiptAcknowledgedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "receiptAcknowledgedByUserId" TEXT;

CREATE INDEX IF NOT EXISTS "asset_assignments_receiptAcknowledgedByUserId_idx"
  ON "assets"."asset_assignments"("receiptAcknowledgedByUserId");

CREATE INDEX IF NOT EXISTS "asset_assignments_organizationId_receiptAcknowledgedAt_returnedAt_idx"
  ON "assets"."asset_assignments"("organizationId", "receiptAcknowledgedAt", "returnedAt");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'asset_assignments_receiptAcknowledgedByUserId_fkey'
  ) THEN
    ALTER TABLE "assets"."asset_assignments"
      ADD CONSTRAINT "asset_assignments_receiptAcknowledgedByUserId_fkey"
      FOREIGN KEY ("receiptAcknowledgedByUserId")
      REFERENCES "core"."users"("id")
      ON DELETE SET NULL
      ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE t.typname = 'AssetEssReportType' AND n.nspname = 'assets'
  ) THEN
    CREATE TYPE "assets"."AssetEssReportType" AS ENUM (
      'RECEIPT_ACKNOWLEDGEMENT',
      'DAMAGE'
    );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "assets"."asset_ess_reports" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "assetId" TEXT NOT NULL,
  "assignmentId" TEXT,
  "employeeId" TEXT NOT NULL,
  "reportType" "assets"."AssetEssReportType" NOT NULL,
  "conditionReported" "assets"."AssetCondition",
  "markedInRepair" BOOLEAN NOT NULL DEFAULT false,
  "notes" TEXT,
  "reportedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "asset_ess_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "asset_ess_reports_organizationId_assetId_createdAt_idx"
  ON "assets"."asset_ess_reports"("organizationId", "assetId", "createdAt");

CREATE INDEX IF NOT EXISTS "asset_ess_reports_organizationId_reportType_createdAt_idx"
  ON "assets"."asset_ess_reports"("organizationId", "reportType", "createdAt");

CREATE INDEX IF NOT EXISTS "asset_ess_reports_assignmentId_idx"
  ON "assets"."asset_ess_reports"("assignmentId");

CREATE INDEX IF NOT EXISTS "asset_ess_reports_employeeId_createdAt_idx"
  ON "assets"."asset_ess_reports"("employeeId", "createdAt");

CREATE INDEX IF NOT EXISTS "asset_ess_reports_reportedByUserId_idx"
  ON "assets"."asset_ess_reports"("reportedByUserId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'asset_ess_reports_organizationId_fkey'
  ) THEN
    ALTER TABLE "assets"."asset_ess_reports"
      ADD CONSTRAINT "asset_ess_reports_organizationId_fkey"
      FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'asset_ess_reports_assetId_fkey'
  ) THEN
    ALTER TABLE "assets"."asset_ess_reports"
      ADD CONSTRAINT "asset_ess_reports_assetId_fkey"
      FOREIGN KEY ("assetId") REFERENCES "assets"."assets"("id")
      ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'asset_ess_reports_assignmentId_fkey'
  ) THEN
    ALTER TABLE "assets"."asset_ess_reports"
      ADD CONSTRAINT "asset_ess_reports_assignmentId_fkey"
      FOREIGN KEY ("assignmentId") REFERENCES "assets"."asset_assignments"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'asset_ess_reports_employeeId_fkey'
  ) THEN
    ALTER TABLE "assets"."asset_ess_reports"
      ADD CONSTRAINT "asset_ess_reports_employeeId_fkey"
      FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'asset_ess_reports_reportedByUserId_fkey'
  ) THEN
    ALTER TABLE "assets"."asset_ess_reports"
      ADD CONSTRAINT "asset_ess_reports_reportedByUserId_fkey"
      FOREIGN KEY ("reportedByUserId") REFERENCES "core"."users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
