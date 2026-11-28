-- Period × agency statutory remittance ledger (TT: BIR / NIB / Health).

CREATE TYPE "payroll"."StatutoryRemittanceAgency" AS ENUM ('PAYE', 'NIS', 'HEALTH');

CREATE TYPE "payroll"."StatutoryRemittanceLedgerStatus" AS ENUM (
  'DUE',
  'PREPARED',
  'PAID_FILED'
);

CREATE TABLE "payroll"."statutory_remittance_ledger_entries" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "payrollPeriodId" TEXT NOT NULL,
  "agency" "payroll"."StatutoryRemittanceAgency" NOT NULL,
  "status" "payroll"."StatutoryRemittanceLedgerStatus" NOT NULL DEFAULT 'DUE',
  "amountDue" DECIMAL(14,2) NOT NULL DEFAULT 0,
  "currencyCode" TEXT NOT NULL DEFAULT 'TTD',
  "reference" TEXT,
  "preparedAt" TIMESTAMP(3),
  "preparedByUserId" TEXT,
  "paidFiledAt" TIMESTAMP(3),
  "paidFiledByUserId" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "statutory_remittance_ledger_entries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "statutory_remittance_ledger_entries_organizationId_payrollPeriodId_agency_key"
  ON "payroll"."statutory_remittance_ledger_entries"("organizationId", "payrollPeriodId", "agency");

CREATE INDEX "statutory_remittance_ledger_entries_organizationId_status_idx"
  ON "payroll"."statutory_remittance_ledger_entries"("organizationId", "status");

CREATE INDEX "statutory_remittance_ledger_entries_payrollPeriodId_idx"
  ON "payroll"."statutory_remittance_ledger_entries"("payrollPeriodId");

CREATE INDEX "statutory_remittance_ledger_entries_preparedByUserId_idx"
  ON "payroll"."statutory_remittance_ledger_entries"("preparedByUserId");

CREATE INDEX "statutory_remittance_ledger_entries_paidFiledByUserId_idx"
  ON "payroll"."statutory_remittance_ledger_entries"("paidFiledByUserId");

ALTER TABLE "payroll"."statutory_remittance_ledger_entries"
  ADD CONSTRAINT "statutory_remittance_ledger_entries_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payroll"."statutory_remittance_ledger_entries"
  ADD CONSTRAINT "statutory_remittance_ledger_entries_payrollPeriodId_fkey"
  FOREIGN KEY ("payrollPeriodId") REFERENCES "payroll"."payroll_periods"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll"."statutory_remittance_ledger_entries"
  ADD CONSTRAINT "statutory_remittance_ledger_entries_preparedByUserId_fkey"
  FOREIGN KEY ("preparedByUserId") REFERENCES "core"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "payroll"."statutory_remittance_ledger_entries"
  ADD CONSTRAINT "statutory_remittance_ledger_entries_paidFiledByUserId_fkey"
  FOREIGN KEY ("paidFiledByUserId") REFERENCES "core"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
