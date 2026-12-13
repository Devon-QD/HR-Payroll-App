-- Planned job changes and probation plans. Three new, empty tables: nobody is
-- moved, no probation gets a plan, and nothing existing is changed.

CREATE TABLE "hr"."employee_job_changes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "placement" TEXT NOT NULL,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "fromDepartmentId" TEXT,
    "fromPositionId" TEXT,
    "toDepartmentId" TEXT NOT NULL,
    "toPositionId" TEXT,
    "reportsToPositionId" TEXT,
    "referenceNumber" TEXT,
    "reason" TEXT NOT NULL,
    "notes" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "problem" TEXT,
    "impact" JSONB,
    "proposedByUserId" TEXT NOT NULL,
    "proposedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "appliedAt" TIMESTAMP(3),
    "appliedAssignmentId" TEXT,
    "cancelledByUserId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_job_changes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hr"."probation_plans" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "startsOn" DATE NOT NULL,
    "reviewerUserId" TEXT NOT NULL,
    "objectives" JSONB NOT NULL DEFAULT '[]',
    "secondPerson" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "probation_plans_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "hr"."probation_reviews" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "dueOn" DATE NOT NULL,
    "needsAppraisal" BOOLEAN NOT NULL DEFAULT false,
    "appraisalId" TEXT,
    "decisionId" TEXT,
    "result" TEXT,
    "objectiveResults" JSONB,
    "comments" TEXT,
    "recommendation" TEXT,
    "reference" TEXT,
    "completedAt" TIMESTAMP(3),
    "completedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "probation_reviews_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "employee_job_changes_organizationId_status_effectiveFrom_idx" ON "hr"."employee_job_changes"("organizationId", "status", "effectiveFrom");

CREATE INDEX "employee_job_changes_employeeId_proposedAt_idx" ON "hr"."employee_job_changes"("employeeId", "proposedAt");

CREATE UNIQUE INDEX "probation_plans_contractId_key" ON "hr"."probation_plans"("contractId");

CREATE INDEX "probation_plans_organizationId_reviewerUserId_idx" ON "hr"."probation_plans"("organizationId", "reviewerUserId");

CREATE INDEX "probation_plans_employeeId_idx" ON "hr"."probation_plans"("employeeId");

CREATE INDEX "probation_reviews_planId_dueOn_idx" ON "hr"."probation_reviews"("planId", "dueOn");

CREATE INDEX "probation_reviews_completedAt_dueOn_idx" ON "hr"."probation_reviews"("completedAt", "dueOn");

ALTER TABLE "hr"."employee_job_changes" ADD CONSTRAINT "employee_job_changes_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "hr"."probation_plans" ADD CONSTRAINT "probation_plans_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "hr"."employment_contracts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "hr"."probation_reviews" ADD CONSTRAINT "probation_reviews_planId_fkey" FOREIGN KEY ("planId") REFERENCES "hr"."probation_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One open move per person, and one open extra position per person and position.
CREATE UNIQUE INDEX "employee_job_changes_one_open_move" ON "hr"."employee_job_changes"("employeeId") WHERE "placement" = 'MOVE' AND "status" IN ('PROPOSED', 'APPROVED');
CREATE UNIQUE INDEX "employee_job_changes_one_open_beside" ON "hr"."employee_job_changes"("employeeId", "toPositionId") WHERE "placement" = 'BESIDE' AND "status" IN ('PROPOSED', 'APPROVED');
