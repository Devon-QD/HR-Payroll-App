-- Disciplinary and grievance cases (v0.38.0).
-- Additive only:
--   * five enums and two new tables in the hr schema;
--   * one permission, cases.manage, inserted with ON CONFLICT DO NOTHING;
--   * a grant of cases.manage on the HR Officer catalogue role only, matched
--     by its deterministic catalogue id, inserted with WHERE NOT EXISTS.
-- Cases are confidential: no automatic access for administrators, and no
-- grant to SYSTEM_ADMINISTRATOR (same rule as desk.confidential).
-- No existing table or row is changed.


-- CreateEnum
CREATE TYPE "hr"."EmployeeCaseType" AS ENUM ('DISCIPLINARY', 'GRIEVANCE');

-- CreateEnum
CREATE TYPE "hr"."EmployeeCaseStage" AS ENUM ('REPORTED', 'INVESTIGATION', 'HEARING', 'OUTCOME', 'APPEAL', 'CLOSED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "hr"."EmployeeCaseOutcome" AS ENUM ('NO_ACTION', 'VERBAL_WARNING', 'FIRST_WRITTEN_WARNING', 'FINAL_WRITTEN_WARNING', 'DISMISSAL', 'UPHELD', 'PARTLY_UPHELD', 'NOT_UPHELD');

-- CreateEnum
CREATE TYPE "hr"."EmployeeCaseAppealResult" AS ENUM ('UPHELD', 'VARIED', 'OVERTURNED');

-- CreateEnum
CREATE TYPE "hr"."EmployeeCaseEntryKind" AS ENUM ('NOTE', 'MEETING', 'STAGE', 'OUTCOME', 'APPEAL', 'DOCUMENT', 'EMPLOYEE');

-- CreateTable
CREATE TABLE "hr"."employee_cases" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "caseNumber" TEXT NOT NULL,
    "type" "hr"."EmployeeCaseType" NOT NULL,
    "stage" "hr"."EmployeeCaseStage" NOT NULL DEFAULT 'REPORTED',
    "employeeId" TEXT NOT NULL,
    "respondentEmployeeId" TEXT,
    "category" TEXT NOT NULL,
    "severity" TEXT,
    "summary" TEXT NOT NULL,
    "details" TEXT NOT NULL,
    "incidentDate" DATE,
    "handlerUserId" TEXT,
    "hearingAt" TIMESTAMP(3),
    "outcome" "hr"."EmployeeCaseOutcome",
    "outcomeNote" TEXT,
    "outcomeAt" TIMESTAMP(3),
    "warningExpiresOn" DATE,
    "appealedAt" TIMESTAMP(3),
    "appealReason" TEXT,
    "appealResult" "hr"."EmployeeCaseAppealResult",
    "appealNote" TEXT,
    "appealDecidedAt" TIMESTAMP(3),
    "employeeNotifiedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "raisedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."employee_case_entries" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "kind" "hr"."EmployeeCaseEntryKind" NOT NULL,
    "body" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sharedWithEmployee" BOOLEAN NOT NULL DEFAULT false,
    "authorUserId" TEXT,
    "fileStorageKey" TEXT,
    "fileName" TEXT,
    "fileMimeType" TEXT,
    "fileSize" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_case_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_cases_organizationId_type_stage_idx" ON "hr"."employee_cases"("organizationId", "type", "stage");

-- CreateIndex
CREATE INDEX "employee_cases_employeeId_idx" ON "hr"."employee_cases"("employeeId");

-- CreateIndex
CREATE INDEX "employee_cases_respondentEmployeeId_idx" ON "hr"."employee_cases"("respondentEmployeeId");

-- CreateIndex
CREATE INDEX "employee_cases_handlerUserId_idx" ON "hr"."employee_cases"("handlerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_cases_organizationId_caseNumber_key" ON "hr"."employee_cases"("organizationId", "caseNumber");

-- CreateIndex
CREATE INDEX "employee_case_entries_caseId_occurredAt_idx" ON "hr"."employee_case_entries"("caseId", "occurredAt");

-- AddForeignKey
ALTER TABLE "hr"."employee_cases" ADD CONSTRAINT "employee_cases_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employee_cases" ADD CONSTRAINT "employee_cases_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employee_cases" ADD CONSTRAINT "employee_cases_respondentEmployeeId_fkey" FOREIGN KEY ("respondentEmployeeId") REFERENCES "hr"."employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."employee_case_entries" ADD CONSTRAINT "employee_case_entries_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "hr"."employee_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 1. The permission.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('cases.manage', 'Manage confidential disciplinary and grievance cases', 'hr')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Grants on the matching catalogue roles only.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('HR_OFFICER', 'cases.manage')
) AS g(role_code, permission_code)
JOIN "core"."roles" r
  ON r."code" = g.role_code
 AND r."id" = 'role_' || substr(md5(r."organizationId" || ':' || r."code"), 1, 24)
JOIN "core"."permissions" p
  ON p."code" = g.permission_code AND p."isActive" = true
WHERE NOT EXISTS (
  SELECT 1 FROM "core"."role_permissions" x
  WHERE x."roleId" = r."id" AND x."permissionId" = p."id"
)
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
