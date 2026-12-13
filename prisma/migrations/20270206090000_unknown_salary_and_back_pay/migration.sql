-- Unknown and back-dated salary. Nothing existing is changed: every contract
-- keeps its salary, and every table below starts empty.

-- A contract can wait for its salary. Empty means "not known yet".
ALTER TABLE "hr"."employment_contracts" ALTER COLUMN "baseSalary" DROP NOT NULL;

CREATE TABLE "hr"."contract_salary_steps" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "baseSalary" DECIMAL(14,2) NOT NULL,
    "kind" TEXT NOT NULL,
    "approvedOn" DATE,
    "reference" TEXT,
    "enteredByUserId" TEXT,
    "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "contract_salary_steps_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "contract_salary_steps_contractId_effectiveFrom_key" ON "hr"."contract_salary_steps"("contractId", "effectiveFrom");
CREATE INDEX "contract_salary_steps_organizationId_employeeId_idx" ON "hr"."contract_salary_steps"("organizationId", "employeeId");
ALTER TABLE "hr"."contract_salary_steps" ADD CONSTRAINT "contract_salary_steps_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "payroll"."employee_payroll_standings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "paidHere" BOOLEAN NOT NULL,
    "note" TEXT,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "employee_payroll_standings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "employee_payroll_standings_employeeId_key" ON "payroll"."employee_payroll_standings"("employeeId");
CREATE INDEX "employee_payroll_standings_organizationId_paidHere_idx" ON "payroll"."employee_payroll_standings"("organizationId", "paidHere");
ALTER TABLE "payroll"."employee_payroll_standings" ADD CONSTRAINT "employee_payroll_standings_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "payroll"."back_pay_decisions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "payrollPeriodId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "amount" DECIMAL(14,2),
    "paidOn" DATE,
    "note" TEXT NOT NULL,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),
    "withdrawnByUserId" TEXT,
    CONSTRAINT "back_pay_decisions_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "back_pay_decisions_organizationId_employeeId_idx" ON "payroll"."back_pay_decisions"("organizationId", "employeeId");
CREATE INDEX "back_pay_decisions_payrollPeriodId_idx" ON "payroll"."back_pay_decisions"("payrollPeriodId");
-- One standing decision for a person and month.
CREATE UNIQUE INDEX "back_pay_decisions_one_standing" ON "payroll"."back_pay_decisions"("employeeId", "payrollPeriodId") WHERE "withdrawnAt" IS NULL;
ALTER TABLE "payroll"."back_pay_decisions" ADD CONSTRAINT "back_pay_decisions_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll"."back_pay_decisions" ADD CONSTRAINT "back_pay_decisions_payrollPeriodId_fkey" FOREIGN KEY ("payrollPeriodId") REFERENCES "payroll"."payroll_periods"("id") ON DELETE CASCADE ON UPDATE CASCADE;
