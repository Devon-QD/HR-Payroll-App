-- Workflow Studio, step 6: appraisals on Workflow Studio routes, further
-- reviewers, kept versions of the ratings, appeals and follow-ups.
-- Additive only: no stored row is changed. Appraisals already open keep
-- "governed" = false and finish on the earlier process.
-- To go back: switch appraisals to the earlier process first, let the open
-- ones finish, then drop the four tables and the new columns.
ALTER TABLE "hr"."performance_appraisals"
  ADD COLUMN "governed" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "kind" TEXT,
  ADD COLUMN "appealUntil" TIMESTAMP(3);

ALTER TABLE "hr"."appraisal_rounds" ADD COLUMN "kind" TEXT;

ALTER TABLE "hr"."appraisal_templates" ADD COLUMN "appealDays" INTEGER;

-- Ratings by anyone other than the employee and the supervisor.
CREATE TABLE "hr"."appraisal_reviews" (
  "id" TEXT NOT NULL,
  "appraisalId" TEXT NOT NULL,
  "stageKey" TEXT NOT NULL,
  "stageName" TEXT NOT NULL,
  "reviewerUserId" TEXT NOT NULL,
  "ratings" JSONB NOT NULL DEFAULT '{}',
  "comment" TEXT,
  "submittedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "appraisal_reviews_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "appraisal_reviews_appraisalId_stageKey_reviewerUserId_key" ON "hr"."appraisal_reviews"("appraisalId", "stageKey", "reviewerUserId");
CREATE INDEX "appraisal_reviews_reviewerUserId_idx" ON "hr"."appraisal_reviews"("reviewerUserId");
ALTER TABLE "hr"."appraisal_reviews" ADD CONSTRAINT "appraisal_reviews_appraisalId_fkey" FOREIGN KEY ("appraisalId") REFERENCES "hr"."performance_appraisals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The ratings, comments and response as they stood each time they were about to change.
CREATE TABLE "hr"."appraisal_revisions" (
  "id" TEXT NOT NULL,
  "appraisalId" TEXT NOT NULL,
  "revision" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "note" TEXT,
  "overallScore" DECIMAL(7,2),
  "overallBand" TEXT,
  "snapshot" JSONB NOT NULL,
  "createdByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "appraisal_revisions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "appraisal_revisions_appraisalId_revision_key" ON "hr"."appraisal_revisions"("appraisalId", "revision");
ALTER TABLE "hr"."appraisal_revisions" ADD CONSTRAINT "appraisal_revisions_appraisalId_fkey" FOREIGN KEY ("appraisalId") REFERENCES "hr"."performance_appraisals"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "hr"."appraisal_appeals" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "appraisalId" TEXT NOT NULL,
  "employeeId" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "proposedRatings" JSONB,
  "proposedByUserId" TEXT,
  "outcomeComment" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decidedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "appraisal_appeals_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "appraisal_appeals_appraisalId_idx" ON "hr"."appraisal_appeals"("appraisalId");
CREATE INDEX "appraisal_appeals_organizationId_status_idx" ON "hr"."appraisal_appeals"("organizationId", "status");
CREATE INDEX "appraisal_appeals_employeeId_idx" ON "hr"."appraisal_appeals"("employeeId");
-- One open appeal at a time.
CREATE UNIQUE INDEX "appraisal_appeals_one_open_key" ON "hr"."appraisal_appeals"("appraisalId") WHERE "status" = 'PENDING';
ALTER TABLE "hr"."appraisal_appeals" ADD CONSTRAINT "appraisal_appeals_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."appraisal_appeals" ADD CONSTRAINT "appraisal_appeals_appraisalId_fkey" FOREIGN KEY ("appraisalId") REFERENCES "hr"."performance_appraisals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."appraisal_appeals" ADD CONSTRAINT "appraisal_appeals_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "hr"."appraisal_follow_ups" (
  "id" TEXT NOT NULL,
  "appraisalId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "dueOn" DATE NOT NULL,
  "ownerUserId" TEXT,
  "createdByUserId" TEXT,
  "doneAt" TIMESTAMP(3),
  "doneByUserId" TEXT,
  "doneNote" TEXT,
  "remindedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "appraisal_follow_ups_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "appraisal_follow_ups_appraisalId_idx" ON "hr"."appraisal_follow_ups"("appraisalId");
CREATE INDEX "appraisal_follow_ups_dueOn_idx" ON "hr"."appraisal_follow_ups"("dueOn");
ALTER TABLE "hr"."appraisal_follow_ups" ADD CONSTRAINT "appraisal_follow_ups_appraisalId_fkey" FOREIGN KEY ("appraisalId") REFERENCES "hr"."performance_appraisals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
