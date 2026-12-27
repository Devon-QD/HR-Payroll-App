-- Leave Policy Studio, step 6: the Acts, circulars and agreements behind leave
-- rules, and which rule relies on which.
-- Additive only: two empty tables and two empty columns. No existing leave
-- type, profile, policy or balance changes.

-- CreateEnum
CREATE TYPE "hr"."PolicySourceKind" AS ENUM ('ACT', 'REGULATION', 'CIRCULAR', 'CABINET_MINUTE', 'COLLECTIVE_AGREEMENT', 'EMPLOYMENT_CONTRACT', 'INTERNAL_POLICY', 'EXCEPTION', 'OTHER');
CREATE TYPE "hr"."PolicySourceStatus" AS ENUM ('NEEDS_REVIEW', 'VERIFIED', 'NOT_IN_FORCE');

-- CreateTable
CREATE TABLE "hr"."policy_sources" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "hr"."PolicySourceKind" NOT NULL,
    "title" TEXT NOT NULL,
    "referenceNumber" TEXT,
    "issuingAuthority" TEXT,
    "appliesTo" TEXT,
    "issuedOn" DATE,
    "effectiveFrom" DATE,
    "endsOn" DATE,
    "link" TEXT,
    "notes" TEXT,
    "status" "hr"."PolicySourceStatus" NOT NULL DEFAULT 'NEEDS_REVIEW',
    "checkedByUserId" TEXT,
    "checkedAt" TIMESTAMP(3),
    "fileStorageKey" TEXT,
    "fileName" TEXT,
    "fileMimeType" TEXT,
    "fileSize" INTEGER,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "policy_sources_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "policy_sources_dates" CHECK ("endsOn" IS NULL OR "effectiveFrom" IS NULL OR "endsOn" >= "effectiveFrom")
);

-- CreateTable
CREATE TABLE "hr"."policy_source_links" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "leaveTypeId" TEXT,
    "profileVersionId" TEXT,
    "sickPolicyVersionId" TEXT,
    "clause" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "policy_source_links_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "policy_source_links_one_rule" CHECK (num_nonnulls("leaveTypeId", "profileVersionId", "sickPolicyVersionId") = 1)
);

-- AlterTable
ALTER TABLE "hr"."employment_profile_amounts" ADD COLUMN "sourceId" TEXT,
ADD COLUMN "sourceClause" TEXT;

-- CreateIndex
CREATE INDEX "policy_sources_organizationId_isArchived_idx" ON "hr"."policy_sources"("organizationId", "isArchived");
CREATE UNIQUE INDEX "policy_source_links_sourceId_leaveTypeId_key" ON "hr"."policy_source_links"("sourceId", "leaveTypeId");
CREATE UNIQUE INDEX "policy_source_links_sourceId_profileVersionId_key" ON "hr"."policy_source_links"("sourceId", "profileVersionId");
CREATE UNIQUE INDEX "policy_source_links_sourceId_sickPolicyVersionId_key" ON "hr"."policy_source_links"("sourceId", "sickPolicyVersionId");
CREATE INDEX "policy_source_links_leaveTypeId_idx" ON "hr"."policy_source_links"("leaveTypeId");
CREATE INDEX "policy_source_links_profileVersionId_idx" ON "hr"."policy_source_links"("profileVersionId");
CREATE INDEX "policy_source_links_sickPolicyVersionId_idx" ON "hr"."policy_source_links"("sickPolicyVersionId");
CREATE INDEX "employment_profile_amounts_sourceId_idx" ON "hr"."employment_profile_amounts"("sourceId");

-- AddForeignKey
ALTER TABLE "hr"."policy_sources" ADD CONSTRAINT "policy_sources_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."policy_source_links" ADD CONSTRAINT "policy_source_links_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "hr"."policy_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr"."policy_source_links" ADD CONSTRAINT "policy_source_links_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "hr"."leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."policy_source_links" ADD CONSTRAINT "policy_source_links_profileVersionId_fkey" FOREIGN KEY ("profileVersionId") REFERENCES "hr"."employment_profile_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."policy_source_links" ADD CONSTRAINT "policy_source_links_sickPolicyVersionId_fkey" FOREIGN KEY ("sickPolicyVersionId") REFERENCES "hr"."sick_policy_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."employment_profile_amounts" ADD CONSTRAINT "employment_profile_amounts_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "hr"."policy_sources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
