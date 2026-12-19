-- v0.199.0: set an asset aside for someone joining. Additive; no backfill.
ALTER TABLE "assets"."assets"
  ADD COLUMN "setAsideForEmployeeId" TEXT,
  ADD COLUMN "setAsideAt" TIMESTAMP(3),
  ADD COLUMN "setAsideByUserId" TEXT;

CREATE INDEX "assets_setAsideForEmployeeId_idx" ON "assets"."assets"("setAsideForEmployeeId");

ALTER TABLE "assets"."assets"
  ADD CONSTRAINT "assets_setAsideForEmployeeId_fkey" FOREIGN KEY ("setAsideForEmployeeId")
  REFERENCES "hr"."employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;
