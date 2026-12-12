-- Allowance classification. Existing categories keep their taxable checkbox:
-- a non-taxable category stays a simple legacy exemption until an administrator
-- records a dispensation, a partial limit, or separate PAYE and NIS treatment.
-- Posted payslip snapshots are not rewritten.

CREATE TYPE "hr"."AllowanceTaxClassification" AS ENUM (
  'TAXABLE',
  'NON_TAXABLE',
  'PARTIALLY_TAXABLE'
);

CREATE TYPE "hr"."AllowanceAmountBasis" AS ENUM (
  'FIXED',
  'VARIABLE'
);

CREATE TYPE "hr"."AllowancePaymentPattern" AS ENUM (
  'RECURRING',
  'ONE_TIME'
);

CREATE TYPE "hr"."AllowanceTd1Treatment" AS ENUM (
  'INCLUDE_IN_TAXABLE_EMOLUMENTS',
  'EXCLUDE_FROM_TAXABLE_INCOME',
  'NOT_EMPLOYMENT_INCOME'
);

CREATE TYPE "hr"."AllowanceTd4Category" AS ENUM (
  'REMUNERATION',
  'COMMISSION',
  'ALLOWANCE_IT76',
  'TRAVEL_ALLOWANCE',
  'OTHER_ALLOWANCE',
  'NOT_REPORTED'
);

ALTER TABLE "hr"."allowance_categories"
  ADD COLUMN "taxClassification" "hr"."AllowanceTaxClassification" NOT NULL DEFAULT 'TAXABLE',
  ADD COLUMN "amountBasis" "hr"."AllowanceAmountBasis" NOT NULL DEFAULT 'FIXED',
  ADD COLUMN "paymentPattern" "hr"."AllowancePaymentPattern" NOT NULL DEFAULT 'RECURRING',
  ADD COLUMN "payeApplicable" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "nisApplicable" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "healthApplicable" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "td1Treatment" "hr"."AllowanceTd1Treatment" NOT NULL DEFAULT 'INCLUDE_IN_TAXABLE_EMOLUMENTS',
  ADD COLUMN "td4Category" "hr"."AllowanceTd4Category" NOT NULL DEFAULT 'OTHER_ALLOWANCE',
  ADD COLUMN "effectiveFrom" DATE,
  ADD COLUMN "effectiveTo" DATE,
  ADD COLUMN "approvedExemptLimitMonthly" DECIMAL(14,2),
  ADD COLUMN "birApprovalReference" TEXT,
  ADD COLUMN "exemptionRequiresApproval" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "subjectToTravellingDispensationCeiling" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "supportingDocumentId" TEXT;

-- Preserve the previous single taxable flag for categories already in use.
UPDATE "hr"."allowance_categories"
SET
  "taxClassification" = CASE
    WHEN "isTaxableDefault" THEN 'TAXABLE'::"hr"."AllowanceTaxClassification"
    ELSE 'NON_TAXABLE'::"hr"."AllowanceTaxClassification"
  END,
  "payeApplicable" = "isTaxableDefault",
  "nisApplicable" = "isTaxableDefault",
  "healthApplicable" = "isTaxableDefault",
  "td1Treatment" = CASE
    WHEN "isTaxableDefault" THEN 'INCLUDE_IN_TAXABLE_EMOLUMENTS'::"hr"."AllowanceTd1Treatment"
    ELSE 'EXCLUDE_FROM_TAXABLE_INCOME'::"hr"."AllowanceTd1Treatment"
  END,
  "exemptionRequiresApproval" = false;

CREATE INDEX "allowance_categories_organizationId_taxClassification_idx"
  ON "hr"."allowance_categories" ("organizationId", "taxClassification");

CREATE INDEX "allowance_categories_organizationId_effectiveTo_idx"
  ON "hr"."allowance_categories" ("organizationId", "effectiveTo");

CREATE INDEX "allowance_categories_supportingDocumentId_idx"
  ON "hr"."allowance_categories" ("supportingDocumentId");

ALTER TABLE "hr"."allowance_categories"
  ADD CONSTRAINT "allowance_categories_supportingDocumentId_fkey"
  FOREIGN KEY ("supportingDocumentId") REFERENCES "hr"."stored_files"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "hr"."allowance_category_tax_revisions" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "categoryId" TEXT NOT NULL,
  "previousValues" JSONB NOT NULL,
  "newValues" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "changedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "allowance_category_tax_revisions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "allowance_category_tax_revisions_categoryId_createdAt_idx"
  ON "hr"."allowance_category_tax_revisions" ("categoryId", "createdAt");

CREATE INDEX "allowance_category_tax_revisions_organizationId_createdAt_idx"
  ON "hr"."allowance_category_tax_revisions" ("organizationId", "createdAt");

ALTER TABLE "hr"."allowance_category_tax_revisions"
  ADD CONSTRAINT "allowance_category_tax_revisions_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "hr"."allowance_category_tax_revisions"
  ADD CONSTRAINT "allowance_category_tax_revisions_categoryId_fkey"
  FOREIGN KEY ("categoryId") REFERENCES "hr"."allowance_categories"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
