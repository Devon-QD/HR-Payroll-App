-- Expiry reminders (additive: empty columns only, nothing existing changes).
-- renewedById: the newer copy that replaced this one, kept as history.
-- remindersOffAt: marked "not needed", so no more reminders.
ALTER TABLE "hr"."employee_credentials"
  ADD COLUMN "renewedById" TEXT,
  ADD COLUMN "remindersOffAt" TIMESTAMP(3),
  ADD COLUMN "remindersOffByUserId" TEXT;
ALTER TABLE "hr"."employee_training_records"
  ADD COLUMN "addedByUserId" TEXT,
  ADD COLUMN "renewedById" TEXT,
  ADD COLUMN "remindersOffAt" TIMESTAMP(3),
  ADD COLUMN "remindersOffByUserId" TEXT;

CREATE UNIQUE INDEX "employee_credentials_renewedById_key" ON "hr"."employee_credentials"("renewedById");
CREATE UNIQUE INDEX "employee_training_records_renewedById_key" ON "hr"."employee_training_records"("renewedById");

ALTER TABLE "hr"."employee_credentials"
  ADD CONSTRAINT "employee_credentials_renewedById_fkey"
  FOREIGN KEY ("renewedById") REFERENCES "hr"."employee_credentials"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "hr"."employee_training_records"
  ADD CONSTRAINT "employee_training_records_renewedById_fkey"
  FOREIGN KEY ("renewedById") REFERENCES "hr"."employee_training_records"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
