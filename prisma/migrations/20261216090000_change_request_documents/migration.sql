-- Supporting documents on change requests (v0.42.0): bank changes need one.
-- Additive only: four new nullable columns. No existing row is changed.

-- AlterTable
ALTER TABLE "hr"."employee_change_requests" ADD COLUMN     "documentFileName" TEXT,
ADD COLUMN     "documentMimeType" TEXT,
ADD COLUMN     "documentSize" INTEGER,
ADD COLUMN     "documentStorageKey" TEXT;

