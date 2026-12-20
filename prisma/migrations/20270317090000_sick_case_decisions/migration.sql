-- Extended sick leave, step 4: decisions on the pay of extended sick days.
-- Additive only:
--   * three new tables (decided periods, decisions, case documents) and their enums;
--   * one permission, leave.medical.view, inserted with ON CONFLICT DO NOTHING;
--   * a grant of leave.medical.view on the HR Officer catalogue role only,
--     matched by the deterministic catalogue id. Never automatic for administrators.
-- No existing row is changed.


-- CreateEnum
CREATE TYPE "hr"."SickPeriodStatus" AS ENUM ('DECIDED', 'REPLACED');

-- CreateEnum
CREATE TYPE "hr"."SickDecisionKind" AS ENUM ('CLASSIFY', 'EXCEPTION', 'OUTSIDE');

-- CreateEnum
CREATE TYPE "hr"."SickDecisionStatus" AS ENUM ('PENDING', 'APPLIED', 'REJECTED', 'RETURNED', 'CANCELLED');

-- CreateTable
CREATE TABLE "hr"."sick_case_periods" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "payClassId" TEXT NOT NULL,
    "stageNumber" INTEGER,
    "status" "hr"."SickPeriodStatus" NOT NULL DEFAULT 'DECIDED',
    "decisionId" TEXT NOT NULL,
    "replacedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sick_case_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sick_case_decisions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "kind" "hr"."SickDecisionKind" NOT NULL,
    "status" "hr"."SickDecisionStatus" NOT NULL DEFAULT 'PENDING',
    "periods" JSONB NOT NULL,
    "reason" TEXT,
    "authorityName" TEXT,
    "authorityReference" TEXT,
    "authorityDecidedOn" DATE,
    "requestType" TEXT NOT NULL,
    "requestedByUserId" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sick_case_decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."sick_case_documents" (
    "id" TEXT NOT NULL,
    "caseId" TEXT NOT NULL,
    "decisionId" TEXT,
    "kindId" TEXT,
    "fileName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "mimeType" TEXT,
    "fileSize" INTEGER,
    "coversFrom" DATE,
    "coversTo" DATE,
    "uploadedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sick_case_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sick_case_periods_caseId_status_startDate_idx" ON "hr"."sick_case_periods"("caseId", "status", "startDate");

-- CreateIndex
CREATE INDEX "sick_case_periods_decisionId_idx" ON "hr"."sick_case_periods"("decisionId");

-- CreateIndex
CREATE INDEX "sick_case_periods_replacedById_idx" ON "hr"."sick_case_periods"("replacedById");

-- CreateIndex
CREATE INDEX "sick_case_periods_payClassId_idx" ON "hr"."sick_case_periods"("payClassId");

-- CreateIndex
CREATE INDEX "sick_case_decisions_caseId_status_idx" ON "hr"."sick_case_decisions"("caseId", "status");

-- CreateIndex
CREATE INDEX "sick_case_decisions_organizationId_status_idx" ON "hr"."sick_case_decisions"("organizationId", "status");

-- CreateIndex
CREATE INDEX "sick_case_decisions_employeeId_idx" ON "hr"."sick_case_decisions"("employeeId");

-- CreateIndex
CREATE INDEX "sick_case_documents_caseId_idx" ON "hr"."sick_case_documents"("caseId");

-- CreateIndex
CREATE INDEX "sick_case_documents_decisionId_idx" ON "hr"."sick_case_documents"("decisionId");

-- CreateIndex
CREATE INDEX "sick_case_documents_kindId_idx" ON "hr"."sick_case_documents"("kindId");

-- AddForeignKey
ALTER TABLE "hr"."sick_case_periods" ADD CONSTRAINT "sick_case_periods_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "hr"."sick_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_periods" ADD CONSTRAINT "sick_case_periods_payClassId_fkey" FOREIGN KEY ("payClassId") REFERENCES "hr"."sick_pay_classes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_periods" ADD CONSTRAINT "sick_case_periods_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "hr"."sick_case_decisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_periods" ADD CONSTRAINT "sick_case_periods_replacedById_fkey" FOREIGN KEY ("replacedById") REFERENCES "hr"."sick_case_decisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_decisions" ADD CONSTRAINT "sick_case_decisions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_decisions" ADD CONSTRAINT "sick_case_decisions_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "hr"."sick_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_decisions" ADD CONSTRAINT "sick_case_decisions_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_documents" ADD CONSTRAINT "sick_case_documents_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "hr"."sick_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_documents" ADD CONSTRAINT "sick_case_documents_decisionId_fkey" FOREIGN KEY ("decisionId") REFERENCES "hr"."sick_case_decisions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."sick_case_documents" ADD CONSTRAINT "sick_case_documents_kindId_fkey" FOREIGN KEY ("kindId") REFERENCES "hr"."leave_document_kinds"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- A period never ends before it starts.
ALTER TABLE "hr"."sick_case_periods" ADD CONSTRAINT "sick_case_periods_dates_check" CHECK ("endDate" >= "startDate");

-- 1. The permission.
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('leave.medical.view', 'Open medical documents and decide extended sick leave', 'hr')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Grants on the matching catalogue roles only.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('HR_OFFICER', 'leave.medical.view')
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
