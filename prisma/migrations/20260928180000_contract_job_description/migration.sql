-- AlterTable
ALTER TABLE "hr"."employment_contracts" ADD COLUMN     "jobDescriptionId" TEXT;

-- CreateIndex
CREATE INDEX "employment_contracts_jobDescriptionId_idx" ON "hr"."employment_contracts"("jobDescriptionId");

-- AddForeignKey
ALTER TABLE "hr"."employment_contracts" ADD CONSTRAINT "employment_contracts_jobDescriptionId_fkey" FOREIGN KEY ("jobDescriptionId") REFERENCES "hr"."position_job_descriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill current contracts from the current assignment, then the position's current JD.
UPDATE "hr"."employment_contracts" AS contract
SET "jobDescriptionId" = assignment."jobDescriptionId"
FROM "hr"."employee_assignments" AS assignment
WHERE contract."employeeId" = assignment."employeeId"
  AND contract."isCurrent" = true
  AND assignment."isCurrent" = true
  AND contract."jobDescriptionId" IS NULL
  AND assignment."jobDescriptionId" IS NOT NULL;

UPDATE "hr"."employment_contracts" AS contract
SET "jobDescriptionId" = job_description.id
FROM "hr"."position_job_descriptions" AS job_description
WHERE contract."positionId" = job_description."positionId"
  AND contract."jobDescriptionId" IS NULL
  AND job_description."isCurrent" = true
  AND job_description."status" = 'ACTIVE';
