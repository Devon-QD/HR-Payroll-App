-- Records & Governance R3a: record kinds, correspondence register, meetings
-- and decisions, and the action tracker. Additive only: one defaulted
-- column and four new tables; no existing value changes.

-- AlterTable
ALTER TABLE "core"."registry_reference_types" ADD COLUMN IF NOT EXISTS "recordKind" TEXT NOT NULL DEFAULT 'GENERAL';

-- CreateTable
CREATE TABLE IF NOT EXISTS "core"."registry_correspondence" (
    "recordId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'LETTER',
    "counterpartName" TEXT,
    "counterpartOrganisation" TEXT,
    "theirReference" TEXT,
    "theirDate" DATE,
    "transmittedOn" DATE,
    "responseRequired" BOOLEAN NOT NULL DEFAULT false,
    "responseDueDate" DATE,
    "respondedAt" TIMESTAMP(3),
    "responseRecordId" TEXT,
    "assignedToUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_correspondence_pkey" PRIMARY KEY ("recordId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "core"."registry_meetings" (
    "recordId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "bodyName" TEXT NOT NULL,
    "meetingNumber" TEXT,
    "meetingDate" DATE NOT NULL,
    "location" TEXT,
    "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
    "minutesConfirmedOn" DATE,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_meetings_pkey" PRIMARY KEY ("recordId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "core"."registry_decisions" (
    "recordId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "meetingRecordId" TEXT,
    "submissionRecordId" TEXT,
    "classification" TEXT NOT NULL DEFAULT 'FOR_APPROVAL',
    "agendaOrder" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_decisions_pkey" PRIMARY KEY ("recordId")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "core"."registry_actions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recordId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "details" TEXT,
    "ownerUserId" TEXT,
    "ownerDepartmentId" TEXT,
    "dueDate" DATE,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "progressNote" TEXT,
    "evidenceNote" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedByUserId" TEXT,
    "cancelReason" TEXT,
    "lastReminderOn" DATE,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "registry_actions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_correspondence_organizationId_direction_transmitte_idx" ON "core"."registry_correspondence"("organizationId", "direction", "transmittedOn");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_correspondence_organizationId_responseRequired_res_idx" ON "core"."registry_correspondence"("organizationId", "responseRequired", "respondedAt", "responseDueDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_correspondence_assignedToUserId_idx" ON "core"."registry_correspondence"("assignedToUserId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_meetings_organizationId_meetingDate_idx" ON "core"."registry_meetings"("organizationId", "meetingDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_decisions_meetingRecordId_idx" ON "core"."registry_decisions"("meetingRecordId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_decisions_submissionRecordId_idx" ON "core"."registry_decisions"("submissionRecordId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_actions_organizationId_status_dueDate_idx" ON "core"."registry_actions"("organizationId", "status", "dueDate");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_actions_recordId_idx" ON "core"."registry_actions"("recordId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "registry_actions_ownerUserId_status_idx" ON "core"."registry_actions"("ownerUserId", "status");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_correspondence" ADD CONSTRAINT "registry_correspondence_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_correspondence" ADD CONSTRAINT "registry_correspondence_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_correspondence" ADD CONSTRAINT "registry_correspondence_responseRecordId_fkey" FOREIGN KEY ("responseRecordId") REFERENCES "core"."registry_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_meetings" ADD CONSTRAINT "registry_meetings_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_meetings" ADD CONSTRAINT "registry_meetings_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_decisions" ADD CONSTRAINT "registry_decisions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_decisions" ADD CONSTRAINT "registry_decisions_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_decisions" ADD CONSTRAINT "registry_decisions_meetingRecordId_fkey" FOREIGN KEY ("meetingRecordId") REFERENCES "core"."registry_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_decisions" ADD CONSTRAINT "registry_decisions_submissionRecordId_fkey" FOREIGN KEY ("submissionRecordId") REFERENCES "core"."registry_records"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_actions" ADD CONSTRAINT "registry_actions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "core"."registry_actions" ADD CONSTRAINT "registry_actions_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "core"."registry_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ----------------------------------------------------------------- checks
ALTER TABLE "core"."registry_reference_types" DROP CONSTRAINT IF EXISTS "registry_reference_types_record_kind_check";
ALTER TABLE "core"."registry_reference_types" ADD CONSTRAINT "registry_reference_types_record_kind_check"
  CHECK ("recordKind" IN ('GENERAL', 'CORRESPONDENCE', 'MEETING', 'DECISION', 'SUBMISSION'));
ALTER TABLE "core"."registry_correspondence" DROP CONSTRAINT IF EXISTS "registry_correspondence_direction_check";
ALTER TABLE "core"."registry_correspondence" ADD CONSTRAINT "registry_correspondence_direction_check"
  CHECK ("direction" IN ('INCOMING', 'OUTGOING', 'INTERNAL'));
ALTER TABLE "core"."registry_correspondence" DROP CONSTRAINT IF EXISTS "registry_correspondence_channel_check";
ALTER TABLE "core"."registry_correspondence" ADD CONSTRAINT "registry_correspondence_channel_check"
  CHECK ("channel" IN ('LETTER', 'EMAIL', 'HAND', 'COURIER', 'PORTAL', 'OTHER'));
ALTER TABLE "core"."registry_meetings" DROP CONSTRAINT IF EXISTS "registry_meetings_status_check";
ALTER TABLE "core"."registry_meetings" ADD CONSTRAINT "registry_meetings_status_check"
  CHECK ("status" IN ('SCHEDULED', 'HELD', 'POSTPONED', 'CANCELLED'));
ALTER TABLE "core"."registry_decisions" DROP CONSTRAINT IF EXISTS "registry_decisions_classification_check";
ALTER TABLE "core"."registry_decisions" ADD CONSTRAINT "registry_decisions_classification_check"
  CHECK ("classification" IN ('FOR_APPROVAL', 'FOR_NOTING', 'FOR_INFORMATION', 'FOR_DISCUSSION'));
ALTER TABLE "core"."registry_actions" DROP CONSTRAINT IF EXISTS "registry_actions_status_check";
ALTER TABLE "core"."registry_actions" ADD CONSTRAINT "registry_actions_status_check"
  CHECK ("status" IN ('OPEN', 'IN_PROGRESS', 'DONE', 'CANCELLED'));
ALTER TABLE "core"."registry_actions" DROP CONSTRAINT IF EXISTS "registry_actions_progress_check";
ALTER TABLE "core"."registry_actions" ADD CONSTRAINT "registry_actions_progress_check" CHECK ("progress" BETWEEN 0 AND 100);
