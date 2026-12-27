-- Leave Policy Studio, step 1: employment terms profiles, their versions,
-- the leave each version offers, and dated assignments to people.
-- Additive only: four new tables, one enum and one empty column. No existing
-- row is changed, and nobody is given a profile.

-- CreateEnum
CREATE TYPE "hr"."EmploymentProfileVersionStatus" AS ENUM ('DRAFT', 'ACTIVATED', 'DISCARDED');

-- AlterTable
ALTER TABLE "hr"."leave_requests" ADD COLUMN "leaveTypeLabel" TEXT;

-- CreateTable
CREATE TABLE "hr"."employment_profiles" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employment_profile_versions" (
    "id" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "hr"."EmploymentProfileVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "changeNote" TEXT,
    "effectiveFrom" DATE,
    "createdByUserId" TEXT,
    "activatedByUserId" TEXT,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employment_profile_versions_pkey" PRIMARY KEY ("id"),
    -- An activated version always has its first day.
    CONSTRAINT "employment_profile_versions_activated_has_date" CHECK ("status" <> 'ACTIVATED' OR "effectiveFrom" IS NOT NULL)
);

-- CreateTable
CREATE TABLE "hr"."employment_profile_leave" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "isOffered" BOOLEAN NOT NULL DEFAULT false,
    "displayName" TEXT,
    "helpText" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "employment_profile_leave_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employee_profile_assignments" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "profileId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "endsOn" DATE,
    "reason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_profile_assignments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "employee_profile_assignments_dates" CHECK ("endsOn" IS NULL OR "endsOn" >= "startsOn")
);

-- CreateIndex
CREATE UNIQUE INDEX "employment_profiles_organizationId_name_key" ON "hr"."employment_profiles"("organizationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "employment_profile_versions_profileId_version_key" ON "hr"."employment_profile_versions"("profileId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "employment_profile_versions_profileId_effectiveFrom_key" ON "hr"."employment_profile_versions"("profileId", "effectiveFrom");

-- One draft at a time for a profile (written by hand: Prisma has no partial indexes).
CREATE UNIQUE INDEX "employment_profile_versions_one_draft" ON "hr"."employment_profile_versions"("profileId") WHERE "status" = 'DRAFT';

-- CreateIndex
CREATE INDEX "employment_profile_leave_leaveTypeId_idx" ON "hr"."employment_profile_leave"("leaveTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "employment_profile_leave_versionId_leaveTypeId_key" ON "hr"."employment_profile_leave"("versionId", "leaveTypeId");

-- CreateIndex
CREATE INDEX "employee_profile_assignments_employeeId_startsOn_idx" ON "hr"."employee_profile_assignments"("employeeId", "startsOn");

-- CreateIndex
CREATE INDEX "employee_profile_assignments_profileId_idx" ON "hr"."employee_profile_assignments"("profileId");

-- AddForeignKey
ALTER TABLE "hr"."employment_profiles" ADD CONSTRAINT "employment_profiles_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_profile_versions" ADD CONSTRAINT "employment_profile_versions_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "hr"."employment_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_profile_leave" ADD CONSTRAINT "employment_profile_leave_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "hr"."employment_profile_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employment_profile_leave" ADD CONSTRAINT "employment_profile_leave_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "hr"."leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employee_profile_assignments" ADD CONSTRAINT "employee_profile_assignments_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employee_profile_assignments" ADD CONSTRAINT "employee_profile_assignments_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "hr"."employment_profiles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One profile per person on any day, even if two people save at once. A
-- trigger rather than an exclusion constraint, which would need an extension.
CREATE FUNCTION "hr"."refuse_overlapping_profile_assignment"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('employee-profile:' || NEW."employeeId", 0));
  IF EXISTS (
    SELECT 1 FROM "hr"."employee_profile_assignments" other
    WHERE other."employeeId" = NEW."employeeId"
      AND other."id" <> NEW."id"
      AND other."startsOn" <= COALESCE(NEW."endsOn", 'infinity'::date)
      AND COALESCE(other."endsOn", 'infinity'::date) >= NEW."startsOn"
  ) THEN
    RAISE EXCEPTION 'employee_profile_assignments_no_overlap' USING ERRCODE = 'exclusion_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "employee_profile_assignments_no_overlap"
  BEFORE INSERT OR UPDATE ON "hr"."employee_profile_assignments"
  FOR EACH ROW EXECUTE FUNCTION "hr"."refuse_overlapping_profile_assignment"();
