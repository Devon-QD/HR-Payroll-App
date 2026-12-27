-- Leave Policy Studio, step 3: days a year per employment profile version, by
-- service, salary and job class, and where a balance's days came from.
-- Additive only: one new table and one empty column. No existing row is
-- changed, and no balance is recalculated.

-- CreateTable
CREATE TABLE "hr"."employment_profile_amounts" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "daysPerYear" DECIMAL(9,2) NOT NULL,
    "minimumServiceMonths" INTEGER NOT NULL DEFAULT 0,
    "maximumServiceMonths" INTEGER,
    "minimumSalary" DECIMAL(14,2),
    "maximumSalary" DECIMAL(14,2),
    "jobClassificationId" TEXT,
    "prorateFirstYear" BOOLEAN NOT NULL DEFAULT true,
    "prorateFinalYear" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "employment_profile_amounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "employment_profile_amounts_days" CHECK ("daysPerYear" >= 0 AND "daysPerYear" <= 366),
    CONSTRAINT "employment_profile_amounts_service" CHECK ("minimumServiceMonths" >= 0 AND ("maximumServiceMonths" IS NULL OR "maximumServiceMonths" >= "minimumServiceMonths")),
    CONSTRAINT "employment_profile_amounts_salary" CHECK (("minimumSalary" IS NULL OR "minimumSalary" >= 0) AND ("maximumSalary" IS NULL OR "maximumSalary" >= COALESCE("minimumSalary", 0)))
);

-- AlterTable
ALTER TABLE "hr"."employee_leave_balances" ADD COLUMN "profileAmountId" TEXT;

-- CreateIndex
CREATE INDEX "employment_profile_amounts_versionId_idx" ON "hr"."employment_profile_amounts"("versionId");
CREATE INDEX "employment_profile_amounts_leaveTypeId_idx" ON "hr"."employment_profile_amounts"("leaveTypeId");
CREATE INDEX "employment_profile_amounts_jobClassificationId_idx" ON "hr"."employment_profile_amounts"("jobClassificationId");
CREATE INDEX "employee_leave_balances_profileAmountId_idx" ON "hr"."employee_leave_balances"("profileAmountId");

-- AddForeignKey
ALTER TABLE "hr"."employment_profile_amounts" ADD CONSTRAINT "employment_profile_amounts_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "hr"."employment_profile_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."employment_profile_amounts" ADD CONSTRAINT "employment_profile_amounts_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "hr"."leave_types"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr"."employment_profile_amounts" ADD CONSTRAINT "employment_profile_amounts_jobClassificationId_fkey" FOREIGN KEY ("jobClassificationId") REFERENCES "hr"."job_classifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "hr"."employee_leave_balances" ADD CONSTRAINT "employee_leave_balances_profileAmountId_fkey" FOREIGN KEY ("profileAmountId") REFERENCES "hr"."employment_profile_amounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
