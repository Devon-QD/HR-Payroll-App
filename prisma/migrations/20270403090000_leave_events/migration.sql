-- Leave Policy Studio, step 2: leave given for an event, in dated versions,
-- and the private event behind a request.
-- Additive only: three new tables and two enums. No existing row or column is
-- changed, and no leave type asks for an event until HR activates a version.

-- CreateEnum
CREATE TYPE "hr"."LeaveEventVersionStatus" AS ENUM ('DRAFT', 'ACTIVATED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "hr"."LeaveEventPeriod" AS ENUM ('CALENDAR_YEAR', 'CONTRACT', 'LAST_MONTHS', 'EVER');

-- CreateTable
CREATE TABLE "hr"."leave_event_versions" (
    "id" TEXT NOT NULL,
    "leaveTypeId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "hr"."LeaveEventVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "effectiveFrom" DATE,
    "changeNote" TEXT,
    "approversSeeDetails" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "activatedByUserId" TEXT,
    "activatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "leave_event_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."leave_event_kinds" (
    "id" TEXT NOT NULL,
    "versionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "helpText" TEXT,
    "relationships" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "asksEventDate" BOOLEAN NOT NULL DEFAULT true,
    "daysAllowed" DECIMAL(7,2),
    "dayBasis" "hr"."LeaveDayBasis" NOT NULL DEFAULT 'CHARGEABLE',
    "maxEvents" INTEGER,
    "period" "hr"."LeaveEventPeriod",
    "periodMonths" INTEGER,
    "startsWithinDaysBefore" INTEGER,
    "startsWithinDaysAfter" INTEGER,
    "needsDocument" BOOLEAN NOT NULL DEFAULT false,
    "documentKindId" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "leave_event_kinds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."leave_request_events" (
    "leaveRequestId" TEXT NOT NULL,
    "eventKindId" TEXT NOT NULL,
    "relationship" TEXT,
    "eventDate" DATE,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "leave_request_events_pkey" PRIMARY KEY ("leaveRequestId")
);

-- CreateIndex
CREATE UNIQUE INDEX "leave_event_versions_leaveTypeId_version_key" ON "hr"."leave_event_versions"("leaveTypeId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "leave_event_versions_leaveTypeId_effectiveFrom_key" ON "hr"."leave_event_versions"("leaveTypeId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "leave_event_kinds_documentKindId_idx" ON "hr"."leave_event_kinds"("documentKindId");

-- CreateIndex
CREATE UNIQUE INDEX "leave_event_kinds_versionId_key_key" ON "hr"."leave_event_kinds"("versionId", "key");

-- CreateIndex
CREATE INDEX "leave_request_events_eventKindId_idx" ON "hr"."leave_request_events"("eventKindId");

-- AddForeignKey
ALTER TABLE "hr"."leave_event_versions" ADD CONSTRAINT "leave_event_versions_leaveTypeId_fkey" FOREIGN KEY ("leaveTypeId") REFERENCES "hr"."leave_types"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."leave_event_kinds" ADD CONSTRAINT "leave_event_kinds_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "hr"."leave_event_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."leave_event_kinds" ADD CONSTRAINT "leave_event_kinds_documentKindId_fkey" FOREIGN KEY ("documentKindId") REFERENCES "hr"."leave_document_kinds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."leave_request_events" ADD CONSTRAINT "leave_request_events_leaveRequestId_fkey" FOREIGN KEY ("leaveRequestId") REFERENCES "hr"."leave_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."leave_request_events" ADD CONSTRAINT "leave_request_events_eventKindId_fkey" FOREIGN KEY ("eventKindId") REFERENCES "hr"."leave_event_kinds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Written by hand from here: Prisma has no checks or partial indexes.
ALTER TABLE "hr"."leave_event_versions"
  -- An activated version always has its first day.
  ADD CONSTRAINT "leave_event_versions_activated_has_date" CHECK ("status" <> 'ACTIVATED' OR "effectiveFrom" IS NOT NULL);

-- One draft at a time for a leave type.
CREATE UNIQUE INDEX "leave_event_versions_one_draft" ON "hr"."leave_event_versions"("leaveTypeId") WHERE "status" = 'DRAFT';

ALTER TABLE "hr"."leave_event_kinds"
  ADD CONSTRAINT "leave_event_kinds_limits" CHECK (
    ("daysAllowed" IS NULL OR "daysAllowed" > 0)
    AND ("startsWithinDaysBefore" IS NULL OR "startsWithinDaysBefore" >= 0)
    AND ("startsWithinDaysAfter" IS NULL OR "startsWithinDaysAfter" >= 0)
  ),
  -- "At most N" always says over which time; "the last N months" says how many.
  ADD CONSTRAINT "leave_event_kinds_frequency" CHECK (
    ("maxEvents" IS NULL AND "period" IS NULL AND "periodMonths" IS NULL)
    OR ("maxEvents" > 0 AND "period" IS NOT NULL AND ("period" = 'LAST_MONTHS') = ("periodMonths" IS NOT NULL AND "periodMonths" > 0))
  );
