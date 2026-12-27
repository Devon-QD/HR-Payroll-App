-- Reporting history and planned reporting changes. Only adds: no existing row
-- or column is touched, and no earlier history is made up.
--
-- Going back: DROP TRIGGER "reporting_line_history" ON "hr"."positions";
-- DROP TRIGGER "reporting_line_history" ON "hr"."employee_assignments";
-- DROP FUNCTION "hr"."keep_reporting_line"(); then the three tables.

-- CreateTable
CREATE TABLE "core"."org_change_sets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "reason" TEXT,
    "effectiveOn" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "appliedAt" TIMESTAMP(3),
    "cancelledByUserId" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "problem" TEXT,
    "impact" JSONB,

    CONSTRAINT "org_change_sets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "org_change_sets_status_check" CHECK ("status" IN ('DRAFT', 'SUBMITTED', 'SCHEDULED', 'APPLIED', 'DECLINED', 'CANCELLED'))
);

-- CreateTable
CREATE TABLE "core"."org_change_items" (
    "id" TEXT NOT NULL,
    "changeSetId" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "fromPositionId" TEXT,
    "toPositionId" TEXT,

    CONSTRAINT "org_change_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "org_change_items_not_self_check" CHECK ("toPositionId" IS DISTINCT FROM "positionId")
);

-- CreateTable
CREATE TABLE "hr"."reporting_line_history" (
    "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
    "positionId" TEXT,
    "assignmentId" TEXT,
    "reportsToPositionId" TEXT,
    "replacedAt" TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changeSetId" TEXT,

    CONSTRAINT "reporting_line_history_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "reporting_line_history_one_subject_check" CHECK (num_nonnulls("positionId", "assignmentId") = 1)
);

-- CreateIndex
CREATE INDEX "org_change_sets_organizationId_status_effectiveOn_idx" ON "core"."org_change_sets"("organizationId", "status", "effectiveOn");

-- CreateIndex
CREATE INDEX "org_change_items_positionId_idx" ON "core"."org_change_items"("positionId");

-- CreateIndex
CREATE UNIQUE INDEX "org_change_items_changeSetId_positionId_key" ON "core"."org_change_items"("changeSetId", "positionId");

-- CreateIndex
CREATE INDEX "reporting_line_history_positionId_replacedAt_idx" ON "hr"."reporting_line_history"("positionId", "replacedAt");

-- CreateIndex
CREATE INDEX "reporting_line_history_assignmentId_replacedAt_idx" ON "hr"."reporting_line_history"("assignmentId", "replacedAt");

-- CreateIndex
CREATE INDEX "reporting_line_history_changeSetId_idx" ON "hr"."reporting_line_history"("changeSetId");

-- AddForeignKey
ALTER TABLE "core"."org_change_sets" ADD CONSTRAINT "org_change_sets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."org_change_items" ADD CONSTRAINT "org_change_items_changeSetId_fkey" FOREIGN KEY ("changeSetId") REFERENCES "core"."org_change_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."reporting_line_history" ADD CONSTRAINT "reporting_line_history_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "hr"."positions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."reporting_line_history" ADD CONSTRAINT "reporting_line_history_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "hr"."employee_assignments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."reporting_line_history" ADD CONSTRAINT "reporting_line_history_changeSetId_fkey" FOREIGN KEY ("changeSetId") REFERENCES "core"."org_change_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Hand-written from here --------------------------------------------------

-- Keeps the line being replaced, whoever or whatever replaces it. Times are
-- UTC, as Prisma writes them. clock_timestamp: two changes in one transaction
-- stay in order.
CREATE FUNCTION "hr"."keep_reporting_line"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "hr"."reporting_line_history" ("positionId", "assignmentId", "reportsToPositionId", "replacedAt", "changeSetId")
  VALUES (
    CASE WHEN TG_TABLE_NAME = 'positions' THEN OLD."id" END,
    CASE WHEN TG_TABLE_NAME = 'employee_assignments' THEN OLD."id" END,
    OLD."reportsToPositionId",
    timezone('UTC', clock_timestamp()),
    NULLIF(current_setting('app.org_change_set', true), '')
  );
  RETURN NULL;
END $$;
CREATE TRIGGER "reporting_line_history" AFTER UPDATE OF "reportsToPositionId" ON "hr"."positions"
  FOR EACH ROW WHEN (OLD."reportsToPositionId" IS DISTINCT FROM NEW."reportsToPositionId") EXECUTE FUNCTION "hr"."keep_reporting_line"();
CREATE TRIGGER "reporting_line_history" AFTER UPDATE OF "reportsToPositionId" ON "hr"."employee_assignments"
  FOR EACH ROW WHEN (OLD."reportsToPositionId" IS DISTINCT FROM NEW."reportsToPositionId") EXECUTE FUNCTION "hr"."keep_reporting_line"();
