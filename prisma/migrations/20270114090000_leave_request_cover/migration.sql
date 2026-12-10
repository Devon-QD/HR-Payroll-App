-- Who's Out: the colleague covering while someone is on leave (owner
-- request, 10 Dec 2026). Additive and idempotent: one nullable column, its
-- index and a foreign key that clears the cover if that employee is removed.
-- No existing rows are changed.
ALTER TABLE "hr"."leave_requests" ADD COLUMN IF NOT EXISTS "coverEmployeeId" TEXT;

CREATE INDEX IF NOT EXISTS "leave_requests_coverEmployeeId_idx" ON "hr"."leave_requests"("coverEmployeeId");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_coverEmployeeId_fkey'
  ) THEN
    ALTER TABLE "hr"."leave_requests"
      ADD CONSTRAINT "leave_requests_coverEmployeeId_fkey"
      FOREIGN KEY ("coverEmployeeId") REFERENCES "hr"."employees"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
