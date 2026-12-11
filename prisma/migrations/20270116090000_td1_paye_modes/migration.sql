-- TD1 tax modes, declaration history, and optional separate deduction caps.
-- Does not rewrite posted payslip snapshots.

CREATE TYPE "payroll"."Td1TaxMode" AS ENUM (
  'STANDARD_TD1',
  'CUSTOM_TD1',
  'STATUTORY_DEFAULT'
);

CREATE TYPE "payroll"."Td1DeclarationStatus" AS ENUM (
  'NOT_SUBMITTED',
  'INCOMPLETE',
  'SUBMITTED',
  'APPROVED',
  'EXPIRED',
  'SUPERSEDED'
);

ALTER TABLE "payroll"."employee_tax_profiles"
  ADD COLUMN "td1TaxMode" "payroll"."Td1TaxMode" NOT NULL DEFAULT 'STATUTORY_DEFAULT',
  ADD COLUMN "td1DeclarationStatus" "payroll"."Td1DeclarationStatus" NOT NULL DEFAULT 'NOT_SUBMITTED',
  ADD COLUMN "td1DeclarationDate" DATE,
  ADD COLUMN "personalAllowanceEligible" BOOLEAN,
  ADD COLUMN "td1PersonalAllowanceClaimed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "td1NisClaimed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "td1GroupPensionAnnual" DECIMAL(14,2),
  ADD COLUMN "td1UseDeclaredTotal" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "td1DeclaredTotalAnnual" DECIMAL(14,2),
  ADD COLUMN "td1AllowableNisAnnual" DECIMAL(14,2),
  ADD COLUMN "td1PensionAnnual" DECIMAL(14,2),
  ADD COLUMN "td1AnnuityAnnual" DECIMAL(14,2),
  ADD COLUMN "td1HomeAcquisitionAnnual" DECIMAL(14,2),
  ADD COLUMN "td1TertiaryEducationAnnual" DECIMAL(14,2),
  ADD COLUMN "td1AlimonyAnnual" DECIMAL(14,2),
  ADD COLUMN "td1OtherQualifyingAnnual" DECIMAL(14,2),
  ADD COLUMN "td1OtherSeparateAnnual" DECIMAL(14,2),
  ADD COLUMN "td1TaxCreditsAnnual" DECIMAL(14,2),
  ADD COLUMN "td1ReviewDueDate" DATE;

-- Submitted declarations keep the relief the previous engine applied.
-- Profiles with no declaration stay on statutory withholding (no personal allowance).
-- personalAllowanceEligible is set only where a declaration was already on file,
-- because that is the population previously treated as entitled. It is not a
-- guess for employees who never submitted a TD1.
UPDATE "payroll"."employee_tax_profiles"
SET
  "td1TaxMode" = CASE
    WHEN "td1ApprovedByIrd" = true
      OR "personalAllowance" IS NOT NULL
      OR "td1OtherApprovedAnnual" IS NOT NULL
      THEN 'CUSTOM_TD1'::"payroll"."Td1TaxMode"
    WHEN "td1Submitted" = true
      THEN 'STANDARD_TD1'::"payroll"."Td1TaxMode"
    ELSE 'STATUTORY_DEFAULT'::"payroll"."Td1TaxMode"
  END,
  "td1DeclarationStatus" = CASE
    WHEN "td1ApprovedByIrd" = true
      THEN 'APPROVED'::"payroll"."Td1DeclarationStatus"
    WHEN "td1Submitted" = true
      THEN 'SUBMITTED'::"payroll"."Td1DeclarationStatus"
    WHEN "personalAllowance" IS NOT NULL OR "td1OtherApprovedAnnual" IS NOT NULL
      THEN 'INCOMPLETE'::"payroll"."Td1DeclarationStatus"
    ELSE 'NOT_SUBMITTED'::"payroll"."Td1DeclarationStatus"
  END,
  "personalAllowanceEligible" = CASE
    WHEN "td1Submitted" = true
      OR "td1ApprovedByIrd" = true
      OR "personalAllowance" IS NOT NULL
      THEN true
    ELSE NULL
  END,
  "td1PersonalAllowanceClaimed" = (
    "td1Submitted" = true
    OR "td1ApprovedByIrd" = true
    OR "personalAllowance" IS NOT NULL
  ),
  "td1NisClaimed" = ("td1Submitted" = true OR "td1ApprovedByIrd" = true),
  "td1OtherQualifyingAnnual" = "td1OtherApprovedAnnual";

CREATE INDEX "employee_tax_profiles_organizationId_td1DeclarationStatus_idx"
  ON "payroll"."employee_tax_profiles" ("organizationId", "td1DeclarationStatus");

ALTER TABLE "payroll"."paye_tax_configs"
  ADD COLUMN "tertiaryEducationCapAnnual" DECIMAL(14,2),
  ADD COLUMN "firstHomeAllowanceAnnual" DECIMAL(14,2);

CREATE TABLE "payroll"."employee_td1_revisions" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "taxProfileId" TEXT NOT NULL,
  "taxYear" INTEGER NOT NULL,
  "version" INTEGER NOT NULL,
  "taxMode" "payroll"."Td1TaxMode" NOT NULL,
  "declarationStatus" "payroll"."Td1DeclarationStatus" NOT NULL,
  "effectiveFrom" DATE NOT NULL,
  "declarationDate" DATE,
  "birApprovalReference" TEXT,
  "annualDeductionsSnapshot" DECIMAL(14,2),
  "taxCreditsSnapshot" DECIMAL(14,2),
  "configuration" JSONB NOT NULL,
  "reason" TEXT NOT NULL,
  "storedFileId" TEXT,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "employee_td1_revisions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "employee_td1_revisions_taxProfileId_version_key"
  ON "payroll"."employee_td1_revisions" ("taxProfileId", "version");
CREATE INDEX "employee_td1_revisions_employeeId_taxYear_idx"
  ON "payroll"."employee_td1_revisions" ("employeeId", "taxYear");
CREATE INDEX "employee_td1_revisions_organizationId_taxYear_idx"
  ON "payroll"."employee_td1_revisions" ("organizationId", "taxYear");
CREATE INDEX "employee_td1_revisions_storedFileId_idx"
  ON "payroll"."employee_td1_revisions" ("storedFileId");
CREATE INDEX "employee_td1_revisions_createdByUserId_idx"
  ON "payroll"."employee_td1_revisions" ("createdByUserId");

ALTER TABLE "payroll"."employee_td1_revisions"
  ADD CONSTRAINT "employee_td1_revisions_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "payroll"."employee_td1_revisions"
  ADD CONSTRAINT "employee_td1_revisions_employeeId_fkey"
  FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payroll"."employee_td1_revisions"
  ADD CONSTRAINT "employee_td1_revisions_taxProfileId_fkey"
  FOREIGN KEY ("taxProfileId") REFERENCES "payroll"."employee_tax_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payroll"."employee_td1_revisions"
  ADD CONSTRAINT "employee_td1_revisions_storedFileId_fkey"
  FOREIGN KEY ("storedFileId") REFERENCES "hr"."stored_files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payroll"."employee_td1_revisions"
  ADD CONSTRAINT "employee_td1_revisions_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
