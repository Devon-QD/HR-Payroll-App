-- Telling the office about an absence, before or without applying for leave. New table only.
CREATE TABLE "hr"."absence_notices" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "startDate" TIMESTAMP(3) NOT NULL,
    "lastDate" TIMESTAMP(3),
    "note" TEXT,
    "reportedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "absence_notices_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "absence_notices_organizationId_status_idx" ON "hr"."absence_notices"("organizationId", "status");
CREATE INDEX "absence_notices_employeeId_startDate_idx" ON "hr"."absence_notices"("employeeId", "startDate");
ALTER TABLE "hr"."absence_notices" ADD CONSTRAINT "absence_notices_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: the same day is reported once, and the dates and words are ones the app knows.
CREATE UNIQUE INDEX "absence_notices_one_per_day_key" ON "hr"."absence_notices"("employeeId", "startDate") WHERE "status" IN ('PENDING', 'RECEIVED');
ALTER TABLE "hr"."absence_notices" ADD CONSTRAINT "absence_notices_check" CHECK (
  "kind" IN ('SICK', 'FAMILY', 'OTHER')
  AND "status" IN ('PENDING', 'RECEIVED', 'REJECTED', 'RETURNED', 'CANCELLED')
  AND ("lastDate" IS NULL OR "lastDate" >= "startDate")
);
