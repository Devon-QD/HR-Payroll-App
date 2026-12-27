-- Leave Policy Studio, step 8: fuller exceptions, a second check on new
-- policy versions, and reports of a possible work injury.
-- Additive only: two kinds of exception, empty columns on existing
-- exceptions, and two empty tables. No existing row changes.

-- AlterEnum
ALTER TYPE "hr"."LeaveOverrideKind" ADD VALUE 'OFFER_LEAVE';
ALTER TYPE "hr"."LeaveOverrideKind" ADD VALUE 'EXTRA_DAYS';

-- CreateEnum
CREATE TYPE "hr"."PolicyVersionKind" AS ENUM ('EMPLOYMENT_PROFILE', 'LEAVE_EVENTS', 'SICK_POLICY');
CREATE TYPE "hr"."PolicyCheckStatus" AS ENUM ('WAITING', 'APPROVED', 'SENT_BACK');
CREATE TYPE "hr"."WorkInjuryStatus" AS ENUM ('REPORTED', 'CONFIRMED', 'NOT_WORK');

-- AlterTable
ALTER TABLE "hr"."leave_overrides" ADD COLUMN "authorisedByUserId" TEXT,
ADD COLUMN "effectiveFrom" DATE,
ADD COLUMN "effectiveTo" DATE,
ADD COLUMN "fileStorageKey" TEXT,
ADD COLUMN "fileName" TEXT,
ADD COLUMN "fileMimeType" TEXT,
ADD COLUMN "fileSize" INTEGER;

-- CreateTable
CREATE TABLE "hr"."policy_version_checks" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "hr"."PolicyVersionKind" NOT NULL,
    "versionId" TEXT NOT NULL,
    "versionStamp" TIMESTAMP(3) NOT NULL,
    "status" "hr"."PolicyCheckStatus" NOT NULL DEFAULT 'WAITING',
    "requestNote" TEXT,
    "requestedByUserId" TEXT NOT NULL,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "policy_version_checks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "policy_version_checks_someone_else" CHECK ("status" <> 'APPROVED' OR ("decidedByUserId" IS NOT NULL AND "decidedByUserId" <> "requestedByUserId"))
);

-- CreateTable
CREATE TABLE "hr"."leave_injury_reports" (
    "id" TEXT NOT NULL,
    "leaveRequestId" TEXT NOT NULL,
    "status" "hr"."WorkInjuryStatus" NOT NULL DEFAULT 'REPORTED',
    "details" TEXT,
    "reportedByUserId" TEXT,
    "reportedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,

    CONSTRAINT "leave_injury_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "policy_version_checks_organizationId_status_idx" ON "hr"."policy_version_checks"("organizationId", "status");
CREATE INDEX "policy_version_checks_kind_versionId_idx" ON "hr"."policy_version_checks"("kind", "versionId");
-- One question at a time about a version.
CREATE UNIQUE INDEX "policy_version_checks_one_waiting" ON "hr"."policy_version_checks"("kind", "versionId") WHERE "status" = 'WAITING';
CREATE UNIQUE INDEX "leave_injury_reports_leaveRequestId_key" ON "hr"."leave_injury_reports"("leaveRequestId");
CREATE INDEX "leave_injury_reports_status_idx" ON "hr"."leave_injury_reports"("status");

-- AddForeignKey
ALTER TABLE "hr"."policy_version_checks" ADD CONSTRAINT "policy_version_checks_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."leave_injury_reports" ADD CONSTRAINT "leave_injury_reports_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "hr"."leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
