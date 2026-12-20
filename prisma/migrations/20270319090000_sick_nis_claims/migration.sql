-- Extended sick leave, step 6: NIS sickness benefit claims on sick leave cases.
-- Additive only: one new table and its enum. No existing row is changed.

-- CreateEnum
CREATE TYPE "hr"."SickNisClaimStatus" AS ENUM ('NOT_STARTED', 'SUBMITTED', 'QUERIED', 'APPROVED', 'REFUSED', 'PAID');

-- CreateTable
CREATE TABLE "hr"."sick_nis_claims" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "leaveRequestId" TEXT,
    "status" "hr"."SickNisClaimStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "reference" TEXT,
    "coversFrom" DATE NOT NULL,
    "coversTo" DATE NOT NULL,
    "submittedOn" DATE,
    "decidedOn" DATE,
    "estimatedAmount" DECIMAL(14,2),
    "estimateBasis" TEXT,
    "confirmedAmount" DECIMAL(14,2),
    "note" TEXT,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sick_nis_claims_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sick_nis_claims_caseId_idx" ON "hr"."sick_nis_claims"("caseId");

-- CreateIndex
CREATE INDEX "sick_nis_claims_organizationId_status_idx" ON "hr"."sick_nis_claims"("organizationId", "status");

-- CreateIndex
CREATE INDEX "sick_nis_claims_leaveRequestId_idx" ON "hr"."sick_nis_claims"("leaveRequestId");

-- AddForeignKey
ALTER TABLE "hr"."sick_nis_claims" ADD CONSTRAINT "sick_nis_claims_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "hr"."sick_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- A claim never ends before it starts, and amounts are never negative.
ALTER TABLE "hr"."sick_nis_claims" ADD CONSTRAINT "sick_nis_claims_check" CHECK ("coversTo" >= "coversFrom" AND ("confirmedAmount" IS NULL OR "confirmedAmount" >= 0) AND ("estimatedAmount" IS NULL OR "estimatedAmount" >= 0));
