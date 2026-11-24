-- Manual settlement destinations (no ACH routing / account required).

CREATE TYPE "payroll"."BankSettlementMethod" AS ENUM ('ACH', 'MANUAL');

ALTER TABLE "payroll"."employee_bank_accounts"
  ADD COLUMN "settlementMethod" "payroll"."BankSettlementMethod" NOT NULL DEFAULT 'ACH';
