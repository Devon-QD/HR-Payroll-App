-- Physical supporting document receipt on leave requests (upload alternative).
ALTER TABLE "hr"."leave_requests"
ADD COLUMN IF NOT EXISTS "physicalDocumentReceivedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "physicalDocumentReceivedByUserId" TEXT,
ADD COLUMN IF NOT EXISTS "physicalDocumentNote" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'leave_requests_physicalDocumentReceivedByUserId_fkey'
  ) THEN
    ALTER TABLE "hr"."leave_requests"
    ADD CONSTRAINT "leave_requests_physicalDocumentReceivedByUserId_fkey"
    FOREIGN KEY ("physicalDocumentReceivedByUserId")
    REFERENCES "core"."users"("id")
    ON DELETE SET NULL
    ON UPDATE CASCADE;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS "leave_requests_physicalDocumentReceivedByUserId_idx"
ON "hr"."leave_requests"("physicalDocumentReceivedByUserId");
