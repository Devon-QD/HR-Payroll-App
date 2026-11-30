-- Postgres truncated these hand-written index names at 63 chars; rename them
-- to the names Prisma derives so `migrate diff` / `migrate dev` see no drift.
ALTER INDEX IF EXISTS "assets"."asset_assignments_organizationId_expectedReturnAt_returnedAt_id" RENAME TO "asset_assignments_organizationId_expectedReturnAt_returnedA_idx";
ALTER INDEX IF EXISTS "assets"."asset_assignments_organizationId_receiptAcknowledgedAt_returned" RENAME TO "asset_assignments_organizationId_receiptAcknowledgedAt_retu_idx";
ALTER INDEX IF EXISTS "assets"."asset_verification_campaigns_organizationId_status_createdAt_id" RENAME TO "asset_verification_campaigns_organizationId_status_createdA_idx";
ALTER INDEX IF EXISTS "assets"."asset_verification_lines_organizationId_campaignId_observation_" RENAME TO "asset_verification_lines_organizationId_campaignId_observat_idx";
ALTER INDEX IF EXISTS "payroll"."statutory_remittance_ledger_entries_organizationId_payrollPerio" RENAME TO "statutory_remittance_ledger_entries_organizationId_payrollP_key";
