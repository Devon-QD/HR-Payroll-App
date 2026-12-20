-- Extended sick leave, step 7: case reviews are logged as case events.
-- Additive only: one new enum value. No existing row is changed.

-- AlterEnum
ALTER TYPE "hr"."SickCaseEventKind" ADD VALUE 'REVIEWED';

