-- Expense claims (categories and claims).
--
-- ADDITIVE ONLY, under the no-overwrite rule: one new enum and two new
-- tables. No existing table is altered and no existing row is inserted,
-- updated or deleted.
-- CreateEnum
CREATE TYPE "payroll"."ExpenseClaimStatus" AS ENUM ('SUBMITTED', 'RETURNED', 'APPROVED', 'REJECTED', 'CANCELLED', 'IN_PAY_RUN', 'PAID');

-- CreateTable
CREATE TABLE "payroll"."expense_categories" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "limitAmount" DECIMAL(14,2),
    "receiptRequiredAbove" DECIMAL(14,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payroll"."expense_claims" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "claimNumber" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "incurredOn" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "status" "payroll"."ExpenseClaimStatus" NOT NULL DEFAULT 'SUBMITTED',
    "approverUserId" TEXT,
    "routeNote" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "decisionNote" TEXT,
    "payRunId" TEXT,
    "payrollLineItemId" TEXT,
    "paidAt" TIMESTAMP(3),
    "receiptStorageKey" TEXT,
    "receiptFileName" TEXT,
    "receiptMimeType" TEXT,
    "receiptSize" INTEGER,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expense_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_organizationId_name_key" ON "payroll"."expense_categories"("organizationId", "name");

-- CreateIndex
CREATE INDEX "expense_claims_organizationId_status_idx" ON "payroll"."expense_claims"("organizationId", "status");

-- CreateIndex
CREATE INDEX "expense_claims_employeeId_idx" ON "payroll"."expense_claims"("employeeId");

-- CreateIndex
CREATE INDEX "expense_claims_approverUserId_idx" ON "payroll"."expense_claims"("approverUserId");

-- CreateIndex
CREATE INDEX "expense_claims_payRunId_idx" ON "payroll"."expense_claims"("payRunId");

-- CreateIndex
CREATE UNIQUE INDEX "expense_claims_organizationId_claimNumber_key" ON "payroll"."expense_claims"("organizationId", "claimNumber");

-- AddForeignKey
ALTER TABLE "payroll"."expense_categories" ADD CONSTRAINT "expense_categories_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."expense_claims" ADD CONSTRAINT "expense_claims_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."expense_claims" ADD CONSTRAINT "expense_claims_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payroll"."expense_claims" ADD CONSTRAINT "expense_claims_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "payroll"."expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

