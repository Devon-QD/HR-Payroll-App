-- Contract and policy sign-off (v0.37.0).
-- Additive only: two enums and four new tables in the hr schema. No existing table or row is changed.

-- CreateEnum
CREATE TYPE "hr"."PolicyStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "hr"."ContractSignatureParty" AS ENUM ('EMPLOYEE', 'ORGANIZATION');

-- CreateTable
CREATE TABLE "hr"."policies" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "summary" TEXT,
    "status" "hr"."PolicyStatus" NOT NULL DEFAULT 'ACTIVE',
    "audienceKind" "core"."AnnouncementAudienceKind" NOT NULL DEFAULT 'ALL',
    "audienceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "signBy" DATE,
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "signBaselineVersion" INTEGER NOT NULL DEFAULT 1,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),
    "archivedByUserId" TEXT,

    CONSTRAINT "policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."policy_versions" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "changeNote" TEXT,
    "asksAgain" BOOLEAN NOT NULL DEFAULT true,
    "fileStorageKey" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedByUserId" TEXT,

    CONSTRAINT "policy_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."policy_signatures" (
    "id" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "employeeId" TEXT NOT NULL,
    "userId" TEXT,
    "signedName" TEXT NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "documentSha256" TEXT NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "policy_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employment_contract_signatures" (
    "id" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "party" "hr"."ContractSignatureParty" NOT NULL,
    "userId" TEXT,
    "signedName" TEXT NOT NULL,
    "onBehalf" BOOLEAN NOT NULL DEFAULT false,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "documentSha256" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "employment_contract_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "policies_organizationId_status_idx" ON "hr"."policies"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "policy_versions_policyId_version_key" ON "hr"."policy_versions"("policyId", "version");

-- CreateIndex
CREATE INDEX "policy_signatures_policyId_employeeId_idx" ON "hr"."policy_signatures"("policyId", "employeeId");

-- CreateIndex
CREATE INDEX "policy_signatures_employeeId_idx" ON "hr"."policy_signatures"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "policy_signatures_policyVersionId_employeeId_key" ON "hr"."policy_signatures"("policyVersionId", "employeeId");

-- CreateIndex
CREATE INDEX "employment_contract_signatures_contractId_idx" ON "hr"."employment_contract_signatures"("contractId");

-- AddForeignKey
ALTER TABLE "hr"."policies" ADD CONSTRAINT "policies_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_versions" ADD CONSTRAINT "policy_versions_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "hr"."policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_signatures" ADD CONSTRAINT "policy_signatures_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "hr"."policies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_signatures" ADD CONSTRAINT "policy_signatures_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "hr"."policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."policy_signatures" ADD CONSTRAINT "policy_signatures_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_contract_signatures" ADD CONSTRAINT "employment_contract_signatures_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

