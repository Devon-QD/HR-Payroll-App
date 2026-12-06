-- v0.58.0: TD4 certificates (versioned, frozen figures), the employer's TD4 filing record,
-- and a certificate type per employee and year. Additive only: new tables, a new column with a
-- default, and "paid before EdgeConnect" may now be unanswered (NULL). No existing row changes.
CREATE TYPE "payroll"."Td4CertificateStatus" AS ENUM ('DRAFT', 'APPROVED', 'ISSUED', 'SUPERSEDED');

CREATE TYPE "payroll"."Td4FilingStatus" AS ENUM ('NOT_FILED', 'SUBMITTED', 'ACCEPTED', 'REJECTED');

ALTER TABLE "payroll"."td4_employee_years" ALTER COLUMN "paidBeforeEdgeConnect" DROP NOT NULL,
ADD COLUMN "certificateType" TEXT NOT NULL DEFAULT 'Income';

CREATE TABLE "payroll"."td4_certificates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "incomeYear" INTEGER NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "payroll"."Td4CertificateStatus" NOT NULL DEFAULT 'DRAFT',
    "certificateType" TEXT NOT NULL DEFAULT 'Income',
    "figures" JSONB NOT NULL,
    "preparedByUserId" TEXT,
    "preparedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "issuedByUserId" TEXT,
    "issuedAt" TIMESTAMP(3),
    "supersededAt" TIMESTAMP(3),
    "supersededByCertificateId" TEXT,
    "amendmentReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "td4_certificates_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "payroll"."td4_employer_filings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "incomeYear" INTEGER NOT NULL,
    "status" "payroll"."Td4FilingStatus" NOT NULL DEFAULT 'NOT_FILED',
    "submittedOn" DATE,
    "acknowledgementReference" TEXT,
    "notes" TEXT,
    "amendedReturnNeeded" BOOLEAN NOT NULL DEFAULT false,
    "recordedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "td4_employer_filings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "td4_certificates_organizationId_employeeId_incomeYear_version_key" ON "payroll"."td4_certificates"("organizationId", "employeeId", "incomeYear", "version");

CREATE INDEX "td4_certificates_organizationId_incomeYear_status_idx" ON "payroll"."td4_certificates"("organizationId", "incomeYear", "status");

CREATE INDEX "td4_certificates_employeeId_status_idx" ON "payroll"."td4_certificates"("employeeId", "status");

CREATE UNIQUE INDEX "td4_employer_filings_organizationId_incomeYear_key" ON "payroll"."td4_employer_filings"("organizationId", "incomeYear");

ALTER TABLE "payroll"."td4_certificates" ADD CONSTRAINT "td4_certificates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payroll"."td4_certificates" ADD CONSTRAINT "td4_certificates_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "payroll"."td4_employer_filings" ADD CONSTRAINT "td4_employer_filings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
