-- Employee file as a CV. Additive only: three new document types, two
-- optional qualification columns and one optional credential column.
ALTER TYPE "hr"."EmployeeFileChecklistItemType" ADD VALUE IF NOT EXISTS 'WORK_PERMIT';
ALTER TYPE "hr"."EmployeeFileChecklistItemType" ADD VALUE IF NOT EXISTS 'POLICE_CERTIFICATE';
ALTER TYPE "hr"."EmployeeFileChecklistItemType" ADD VALUE IF NOT EXISTS 'RESUME';

ALTER TABLE "hr"."employee_qualification_documents" ADD COLUMN IF NOT EXISTS "awardClass" TEXT;
ALTER TABLE "hr"."employee_qualification_documents" ADD COLUMN IF NOT EXISTS "inProgress" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "hr"."employee_credentials" ADD COLUMN IF NOT EXISTS "referenceNumber" TEXT;
