-- One-off repair (v0.38.1), approved by the owner on 2026-12-04.
-- Before v0.38.1, deleting a draft pay run did not release the expense
-- claims on it: they stayed IN_PAY_RUN pointing at a pay run that no longer
-- exists, so they could never be paid. This puts ONLY those claims back to
-- APPROVED (waiting for payroll) and clears their pay-run link. Claims on an
-- existing pay run, and every other row, are not touched. Each repaired
-- claim gets an audit entry. Safe to run again (it then changes nothing).

-- 1. Audit entries first, while the old values can still be read.
INSERT INTO "audit"."audit_events" ("id", "userId", "organizationId", "moduleKey", "action", "entityType", "entityId", "description", "oldValues", "newValues", "createdAt")
SELECT
  'audit_' || substr(md5('release-orphaned-expense-claim:' || c."id"), 1, 24),
  NULL,
  c."organizationId",
  'payroll',
  'UPDATE',
  'ExpenseClaim',
  c."id",
  'Repair (v0.38.1): expense claim ' || c."claimNumber" || ' was left on a deleted draft pay run; put back to Approved, waiting for payroll.',
  jsonb_build_object('status', c."status", 'payRunId', c."payRunId", 'payrollLineItemId', c."payrollLineItemId"),
  jsonb_build_object('status', 'APPROVED', 'payRunId', NULL, 'payrollLineItemId', NULL),
  CURRENT_TIMESTAMP
FROM "payroll"."expense_claims" c
WHERE c."status" = 'IN_PAY_RUN'
  AND (c."payRunId" IS NULL OR NOT EXISTS (SELECT 1 FROM "payroll"."pay_runs" r WHERE r."id" = c."payRunId"))
ON CONFLICT ("id") DO NOTHING;

-- 2. The repair itself.
UPDATE "payroll"."expense_claims" c
SET "status" = 'APPROVED', "payRunId" = NULL, "payrollLineItemId" = NULL, "updatedAt" = CURRENT_TIMESTAMP
WHERE c."status" = 'IN_PAY_RUN'
  AND (c."payRunId" IS NULL OR NOT EXISTS (SELECT 1 FROM "payroll"."pay_runs" r WHERE r."id" = c."payRunId"));
