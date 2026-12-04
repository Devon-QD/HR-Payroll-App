-- v0.47.0: appraisal templates and rounds, round appraisal flow columns, uploaded job description files. Additive only.
-- CreateEnum
CREATE TYPE "hr"."AppraisalStage" AS ENUM ('RATING', 'FINALISING', 'EMPLOYEE_REVIEW', 'QUERIED', 'SIGN_OFF', 'HR_REVIEW', 'GM_APPROVAL', 'APPROVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "hr"."AppraisalTemplateStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "hr"."AppraisalRoundStatus" AS ENUM ('OPEN', 'CLOSED', 'CANCELLED');

-- AlterTable
ALTER TABLE "hr"."performance_appraisals" ADD COLUMN     "approvalRoute" JSONB,
ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "employeeAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "employeeSignedName" TEXT,
ADD COLUMN     "employeeSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "finalisedAt" TIMESTAMP(3),
ADD COLUMN     "finalisedByUserId" TEXT,
ADD COLUMN     "gmApprovedAt" TIMESTAMP(3),
ADD COLUMN     "gmApprovedByUserId" TEXT,
ADD COLUMN     "gmApproverUserId" TEXT,
ADD COLUMN     "gmComment" TEXT,
ADD COLUMN     "hrComment" TEXT,
ADD COLUMN     "hrReviewedAt" TIMESTAMP(3),
ADD COLUMN     "hrReviewedByUserId" TEXT,
ADD COLUMN     "lastReminderKey" TEXT,
ADD COLUMN     "lockedAt" TIMESTAMP(3),
ADD COLUMN     "nextPeriodGoals" TEXT,
ADD COLUMN     "overallBand" TEXT,
ADD COLUMN     "queryAnsweredAt" TIMESTAMP(3),
ADD COLUMN     "queryOutcome" TEXT,
ADD COLUMN     "queryRaisedAt" TIMESTAMP(3),
ADD COLUMN     "queryReason" TEXT,
ADD COLUMN     "queryResponse" TEXT,
ADD COLUMN     "ratingLabels" JSONB,
ADD COLUMN     "returnedAt" TIMESTAMP(3),
ADD COLUMN     "returnedReason" TEXT,
ADD COLUMN     "roundId" TEXT,
ADD COLUMN     "selfDueDate" TIMESTAMP(3),
ADD COLUMN     "stage" "hr"."AppraisalStage",
ADD COLUMN     "supervisorDueDate" TIMESTAMP(3),
ADD COLUMN     "supervisorOverrideReason" TEXT,
ADD COLUMN     "supervisorSignedAt" TIMESTAMP(3),
ADD COLUMN     "supervisorSignedName" TEXT,
ADD COLUMN     "supervisorSource" TEXT,
ADD COLUMN     "supervisorSubmittedAt" TIMESTAMP(3),
ADD COLUMN     "templateId" TEXT;

-- AlterTable
ALTER TABLE "hr"."performance_appraisal_criteria" ADD COLUMN     "allowComment" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sectionSortOrder" INTEGER,
ADD COLUMN     "sectionTitle" TEXT,
ADD COLUMN     "sectionWeight" DECIMAL(7,2),
ADD COLUMN     "suggestedRating" DECIMAL(7,2),
ADD COLUMN     "templateQuestionId" TEXT;

-- CreateTable
CREATE TABLE "hr"."appraisal_templates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "hr"."AppraisalTemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "ratingLabels" JSONB NOT NULL,
    "requireCommentAtExtremes" BOOLEAN NOT NULL DEFAULT true,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appraisal_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."appraisal_template_sections" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "weight" DECIMAL(7,2) NOT NULL DEFAULT 1,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appraisal_template_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."appraisal_template_questions" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "guidance" TEXT,
    "weight" DECIMAL(7,2) NOT NULL DEFAULT 1,
    "allowComment" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appraisal_template_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."appraisal_rounds" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "templateId" TEXT NOT NULL,
    "selfDueDate" TIMESTAMP(3) NOT NULL,
    "supervisorDueDate" TIMESTAMP(3) NOT NULL,
    "completeByDate" TIMESTAMP(3),
    "status" "hr"."AppraisalRoundStatus" NOT NULL DEFAULT 'OPEN',
    "audience" TEXT NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "appraisal_rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."position_job_description_files" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "storedFileId" TEXT NOT NULL,
    "note" TEXT,
    "isCurrent" BOOLEAN NOT NULL DEFAULT false,
    "uploadedByUserId" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "position_job_description_files_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "appraisal_templates_organizationId_status_idx" ON "hr"."appraisal_templates"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "appraisal_templates_organizationId_name_key" ON "hr"."appraisal_templates"("organizationId", "name");

-- CreateIndex
CREATE INDEX "appraisal_template_sections_templateId_idx" ON "hr"."appraisal_template_sections"("templateId");

-- CreateIndex
CREATE INDEX "appraisal_template_questions_sectionId_idx" ON "hr"."appraisal_template_questions"("sectionId");

-- CreateIndex
CREATE INDEX "appraisal_rounds_organizationId_status_idx" ON "hr"."appraisal_rounds"("organizationId", "status");

-- CreateIndex
CREATE INDEX "appraisal_rounds_templateId_idx" ON "hr"."appraisal_rounds"("templateId");

-- CreateIndex
CREATE INDEX "position_job_description_files_positionId_isCurrent_idx" ON "hr"."position_job_description_files"("positionId", "isCurrent");

-- CreateIndex
CREATE INDEX "position_job_description_files_organizationId_idx" ON "hr"."position_job_description_files"("organizationId");

-- CreateIndex
CREATE INDEX "position_job_description_files_storedFileId_idx" ON "hr"."position_job_description_files"("storedFileId");

-- CreateIndex
CREATE UNIQUE INDEX "position_job_description_files_positionId_versionNumber_key" ON "hr"."position_job_description_files"("positionId", "versionNumber");

-- CreateIndex
CREATE INDEX "performance_appraisals_roundId_idx" ON "hr"."performance_appraisals"("roundId");

-- CreateIndex
CREATE INDEX "performance_appraisals_stage_idx" ON "hr"."performance_appraisals"("stage");

-- AddForeignKey
ALTER TABLE "hr"."performance_appraisals" ADD CONSTRAINT "performance_appraisals_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "hr"."appraisal_rounds"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."performance_appraisals" ADD CONSTRAINT "performance_appraisals_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "hr"."appraisal_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."appraisal_templates" ADD CONSTRAINT "appraisal_templates_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."appraisal_template_sections" ADD CONSTRAINT "appraisal_template_sections_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "hr"."appraisal_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."appraisal_template_questions" ADD CONSTRAINT "appraisal_template_questions_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "hr"."appraisal_template_sections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."appraisal_rounds" ADD CONSTRAINT "appraisal_rounds_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."appraisal_rounds" ADD CONSTRAINT "appraisal_rounds_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "hr"."appraisal_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."position_job_description_files" ADD CONSTRAINT "position_job_description_files_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."position_job_description_files" ADD CONSTRAINT "position_job_description_files_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "hr"."positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."position_job_description_files" ADD CONSTRAINT "position_job_description_files_storedFileId_fkey" FOREIGN KEY ("storedFileId") REFERENCES "hr"."stored_files"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

