-- Hot-path filter indexes for dashboard Needs you, people directory JD title,
-- assets hub attention metrics, and payroll readiness bank-account filters.
-- Additive only (CREATE INDEX IF NOT EXISTS). Safe to deploy / roll back by DROP INDEX.

-- Employment contracts: probation ending (isCurrent + ACTIVE + probationEndDate)
CREATE INDEX IF NOT EXISTS "employment_contracts_isCurrent_status_probationEndDate_idx"
  ON "hr"."employment_contracts"("isCurrent", "status", "probationEndDate");

-- Position job descriptions: directory title resolution (current ACTIVE per position)
CREATE INDEX IF NOT EXISTS "position_job_descriptions_positionId_isCurrent_status_idx"
  ON "hr"."position_job_descriptions"("positionId", "isCurrent", "status");

-- Assets hub / Needs you: non-archived status counts + warranty window
CREATE INDEX IF NOT EXISTS "assets_organizationId_archivedAt_status_idx"
  ON "assets"."assets"("organizationId", "archivedAt", "status");

CREATE INDEX IF NOT EXISTS "assets_organizationId_archivedAt_warrantyEndsOn_idx"
  ON "assets"."assets"("organizationId", "archivedAt", "warrantyEndsOn");

-- Payroll readiness: active non-archived bank accounts nested under employees
CREATE INDEX IF NOT EXISTS "employee_bank_accounts_employeeId_isActive_archivedAt_idx"
  ON "payroll"."employee_bank_accounts"("employeeId", "isActive", "archivedAt");
