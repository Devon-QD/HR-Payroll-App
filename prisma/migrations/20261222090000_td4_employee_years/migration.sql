-- v0.56.0: TD4 "paid by us from" answers per employee and income year. Additive only.
CREATE TABLE "payroll"."td4_employee_years" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "incomeYear" INTEGER NOT NULL,
    "paidBeforeEdgeConnect" BOOLEAN NOT NULL,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "td4_employee_years_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "td4_employee_years_organizationId_employeeId_incomeYear_key" ON "payroll"."td4_employee_years"("organizationId", "employeeId", "incomeYear");

CREATE INDEX "td4_employee_years_employeeId_idx" ON "payroll"."td4_employee_years"("employeeId");

ALTER TABLE "payroll"."td4_employee_years" ADD CONSTRAINT "td4_employee_years_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payroll"."td4_employee_years" ADD CONSTRAINT "td4_employee_years_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
