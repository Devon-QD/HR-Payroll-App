-- Position title level. Existing titles stay; authority is backfilled from the label.
CREATE TYPE "hr"."PositionAuthority" AS ENUM ('NONE', 'JUNIOR', 'SENIOR', 'MANAGER', 'GENERAL_MANAGER');

ALTER TABLE "hr"."positions"
  ADD COLUMN "authority" "hr"."PositionAuthority" NOT NULL DEFAULT 'NONE';

UPDATE "hr"."positions"
SET "authority" = 'GENERAL_MANAGER'
WHERE "title" ILIKE 'general manager%';

UPDATE "hr"."positions"
SET "authority" = 'SENIOR'
WHERE "authority" = 'NONE'
  AND "title" ILIKE 'senior %';

UPDATE "hr"."positions"
SET "authority" = 'JUNIOR'
WHERE "authority" = 'NONE'
  AND "title" ILIKE 'junior %';

UPDATE "hr"."positions"
SET "authority" = 'MANAGER'
WHERE "authority" = 'NONE'
  AND "title" ~* '^manager$';

-- Return-to-duty is a lifecycle flag, not a new leave status.
ALTER TABLE "hr"."leave_requests"
  ADD COLUMN "returnToDutyRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "returnConfirmedAt" TIMESTAMP(3),
  ADD COLUMN "returnConfirmedByUserId" TEXT;

CREATE INDEX "leave_requests_returnConfirmedByUserId_idx"
  ON "hr"."leave_requests"("returnConfirmedByUserId");

ALTER TABLE "hr"."leave_requests"
  ADD CONSTRAINT "leave_requests_returnConfirmedByUserId_fkey"
  FOREIGN KEY ("returnConfirmedByUserId") REFERENCES "core"."users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Staffing picture frozen on each decision. Null on steps decided before this change.
ALTER TABLE "hr"."leave_approval_steps"
  ADD COLUMN "staffingSnapshot" JSONB;

ALTER TABLE "hr"."leave_request_acknowledgements"
  ADD COLUMN "staffingSnapshot" JSONB;
