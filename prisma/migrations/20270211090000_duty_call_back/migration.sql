-- Called back from leave, leave ended early by a confirmed return, and removed
-- forms. Adds empty columns only. No existing row is changed.
ALTER TABLE "hr"."duty_sign_offs"
  ADD COLUMN "recalledFor" TIMESTAMP(3),
  ADD COLUMN "recalledAt" TIMESTAMP(3),
  ADD COLUMN "recalledByUserId" TEXT,
  ADD COLUMN "recallReason" TEXT,
  ADD COLUMN "leaveEndWas" TIMESTAMP(3),
  ADD COLUMN "leaveDaysReturned" DECIMAL(9,2),
  ADD COLUMN "deletedAt" TIMESTAMP(3),
  ADD COLUMN "deletedByUserId" TEXT;
