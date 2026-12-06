-- Asset platform slice 1d: department hierarchy, name history, asset roles,
-- responsible department on assets, department scope on asset grants.
-- Additive only: new nullable columns and new tables. No existing row is
-- written; current departments stay top-level and unclassified until placed.


-- AlterTable
ALTER TABLE "assets"."asset_access_grants" ADD COLUMN     "departmentIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "assets"."assets" ADD COLUMN     "responsibleDepartmentId" TEXT;

-- AlterTable
ALTER TABLE "hr"."departments" ADD COLUMN     "budgetRef" TEXT,
ADD COLUMN     "costCentre" TEXT,
ADD COLUMN     "kind" TEXT,
ADD COLUMN     "managerPositionId" TEXT,
ADD COLUMN     "parentId" TEXT;

-- CreateTable
CREATE TABLE "hr"."department_names" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveUntil" TIMESTAMP(3),
    "reason" TEXT,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "department_names_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "hr"."department_asset_roles" (
    "id" TEXT NOT NULL,
    "departmentId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveUntil" TIMESTAMP(3),
    "note" TEXT,
    "createdByUserId" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedByUserId" TEXT,
    "endReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "department_asset_roles_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "department_names_departmentId_effectiveFrom_idx" ON "hr"."department_names"("departmentId", "effectiveFrom");

-- CreateIndex
CREATE INDEX "department_asset_roles_departmentId_endedAt_idx" ON "hr"."department_asset_roles"("departmentId", "endedAt");

-- CreateIndex
CREATE INDEX "department_asset_roles_employeeId_endedAt_idx" ON "hr"."department_asset_roles"("employeeId", "endedAt");

-- CreateIndex
CREATE INDEX "assets_responsibleDepartmentId_idx" ON "assets"."assets"("responsibleDepartmentId");

-- CreateIndex
CREATE INDEX "departments_parentId_idx" ON "hr"."departments"("parentId");

-- AddForeignKey
ALTER TABLE "hr"."departments" ADD CONSTRAINT "departments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "hr"."departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."departments" ADD CONSTRAINT "departments_managerPositionId_fkey" FOREIGN KEY ("managerPositionId") REFERENCES "hr"."positions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."department_names" ADD CONSTRAINT "department_names_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "hr"."departments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."department_asset_roles" ADD CONSTRAINT "department_asset_roles_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "hr"."departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "hr"."department_asset_roles" ADD CONSTRAINT "department_asset_roles_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "hr"."employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."assets" ADD CONSTRAINT "assets_responsibleDepartmentId_fkey" FOREIGN KEY ("responsibleDepartmentId") REFERENCES "hr"."departments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Guard rails the application also checks.
ALTER TABLE "hr"."departments" ADD CONSTRAINT "departments_kind_check"
  CHECK ("kind" IS NULL OR "kind" IN ('DIVISION', 'DEPARTMENT', 'UNIT', 'SECTION', 'TEAM'));
ALTER TABLE "hr"."departments" ADD CONSTRAINT "departments_not_own_parent"
  CHECK ("parentId" IS NULL OR "parentId" <> "id");
ALTER TABLE "hr"."department_asset_roles" ADD CONSTRAINT "department_asset_roles_role_check"
  CHECK ("role" IN ('CUSTODIAN', 'ALTERNATE', 'ASSET_OFFICER', 'TECH_AUTHORITY'));
ALTER TABLE "hr"."department_names" ADD CONSTRAINT "department_names_dates_check"
  CHECK ("effectiveUntil" IS NULL OR "effectiveUntil" >= "effectiveFrom");
