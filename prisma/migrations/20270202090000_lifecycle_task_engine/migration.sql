-- Lifecycle task engine: own tasks, owners, dependencies, deferral, waivers,
-- checks, and template versions, on the existing onboarding and exit tables.
--
-- Additive. No row is changed: tasks on existing cases keep their code, owner
-- and due date, and have no requirement keys, so nothing settles them by itself.
-- `code` becomes optional because a task an organisation writes has none.

-- AlterTable
ALTER TABLE "hr"."employee_lifecycle_template_tasks" ADD COLUMN     "dependsOn" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "dueAnchor" TEXT,
ADD COLUMN     "dueOffsetDays" INTEGER,
ADD COLUMN     "instructions" TEXT,
ADD COLUMN     "neededBy" TEXT,
ADD COLUMN     "needsCheck" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "ownerKind" TEXT,
ADD COLUMN     "requirementKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "taskKey" TEXT,
ADD COLUMN     "waivable" BOOLEAN NOT NULL DEFAULT true,
ALTER COLUMN "code" DROP NOT NULL;

-- AlterTable
ALTER TABLE "hr"."employee_lifecycle_templates" ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "hr"."employee_offboarding_cases" ADD COLUMN     "templateId" TEXT,
ADD COLUMN     "templateVersion" INTEGER;

-- AlterTable
ALTER TABLE "hr"."employee_offboarding_tasks" ADD COLUMN     "deferredAt" TIMESTAMP(3),
ADD COLUMN     "deferredByUserId" TEXT,
ADD COLUMN     "deferredReason" TEXT,
ADD COLUMN     "deferredUntil" DATE,
ADD COLUMN     "dependsOn" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "dueAnchor" TEXT,
ADD COLUMN     "dueOffsetDays" INTEGER,
ADD COLUMN     "instructions" TEXT,
ADD COLUMN     "mandatory" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "neededBy" TEXT,
ADD COLUMN     "needsCheck" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "ownerKind" TEXT,
ADD COLUMN     "requirementKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "settledBySystem" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "submittedByUserId" TEXT,
ADD COLUMN     "taskKey" TEXT,
ADD COLUMN     "waivable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waivedAt" TIMESTAMP(3),
ADD COLUMN     "waivedByUserId" TEXT,
ADD COLUMN     "waivedReason" TEXT,
ALTER COLUMN "code" DROP NOT NULL;

-- AlterTable
ALTER TABLE "hr"."employee_onboarding_cases" ADD COLUMN     "templateId" TEXT,
ADD COLUMN     "templateVersion" INTEGER;

-- AlterTable
ALTER TABLE "hr"."employee_onboarding_tasks" ADD COLUMN     "deferredAt" TIMESTAMP(3),
ADD COLUMN     "deferredByUserId" TEXT,
ADD COLUMN     "deferredReason" TEXT,
ADD COLUMN     "deferredUntil" DATE,
ADD COLUMN     "dependsOn" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "dueAnchor" TEXT,
ADD COLUMN     "dueOffsetDays" INTEGER,
ADD COLUMN     "instructions" TEXT,
ADD COLUMN     "mandatory" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "neededBy" TEXT,
ADD COLUMN     "needsCheck" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ownerId" TEXT,
ADD COLUMN     "ownerKind" TEXT,
ADD COLUMN     "requirementKeys" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "settledBySystem" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "submittedAt" TIMESTAMP(3),
ADD COLUMN     "submittedByUserId" TEXT,
ADD COLUMN     "taskKey" TEXT,
ADD COLUMN     "waivable" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "waivedAt" TIMESTAMP(3),
ADD COLUMN     "waivedByUserId" TEXT,
ADD COLUMN     "waivedReason" TEXT,
ALTER COLUMN "code" DROP NOT NULL;

-- CreateTable
CREATE TABLE "hr"."employee_lifecycle_template_versions" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "tasks" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedByUserId" TEXT,

    CONSTRAINT "employee_lifecycle_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "employee_lifecycle_template_versions_templateId_version_key" ON "hr"."employee_lifecycle_template_versions"("templateId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "employee_lifecycle_template_tasks_templateId_taskKey_key" ON "hr"."employee_lifecycle_template_tasks"("templateId", "taskKey");

-- CreateIndex
CREATE INDEX "employee_offboarding_tasks_ownerKind_ownerId_idx" ON "hr"."employee_offboarding_tasks"("ownerKind", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_offboarding_tasks_caseId_taskKey_key" ON "hr"."employee_offboarding_tasks"("caseId", "taskKey");

-- CreateIndex
CREATE INDEX "employee_onboarding_tasks_ownerKind_ownerId_idx" ON "hr"."employee_onboarding_tasks"("ownerKind", "ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "employee_onboarding_tasks_caseId_taskKey_key" ON "hr"."employee_onboarding_tasks"("caseId", "taskKey");

-- AddForeignKey
ALTER TABLE "hr"."employee_lifecycle_template_versions" ADD CONSTRAINT "employee_lifecycle_template_versions_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "hr"."employee_lifecycle_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Hand-written: the allowed words, and what goes with a deferral or waiver.
ALTER TABLE "hr"."employee_lifecycle_template_tasks" ADD CONSTRAINT "employee_lifecycle_template_tasks_words_check" CHECK (
  ("neededBy" IS NULL OR "neededBy" IN ('MILESTONE', 'COMPLETION'))
  AND ("dueAnchor" IS NULL OR ("dueAnchor" IN ('OPENED', 'START') AND "dueOffsetDays" IS NOT NULL))
  AND ("ownerKind" IS NULL OR ("ownerKind" = 'EMPLOYEE' AND "ownerId" IS NULL) OR ("ownerKind" IN ('DEPARTMENT', 'ROLE') AND "ownerId" IS NOT NULL))
);
ALTER TABLE "hr"."employee_onboarding_tasks" ADD CONSTRAINT "employee_onboarding_tasks_words_check" CHECK (
  ("neededBy" IS NULL OR "neededBy" IN ('MILESTONE', 'COMPLETION'))
  AND ("dueAnchor" IS NULL OR ("dueAnchor" IN ('OPENED', 'START') AND "dueOffsetDays" IS NOT NULL))
  AND ("ownerKind" IS NULL OR ("ownerKind" = 'EMPLOYEE' AND "ownerId" IS NULL) OR ("ownerKind" IN ('DEPARTMENT', 'ROLE') AND "ownerId" IS NOT NULL))
);
ALTER TABLE "hr"."employee_offboarding_tasks" ADD CONSTRAINT "employee_offboarding_tasks_words_check" CHECK (
  ("neededBy" IS NULL OR "neededBy" IN ('MILESTONE', 'COMPLETION'))
  AND ("dueAnchor" IS NULL OR ("dueAnchor" IN ('OPENED', 'START') AND "dueOffsetDays" IS NOT NULL))
  AND ("ownerKind" IS NULL OR ("ownerKind" = 'EMPLOYEE' AND "ownerId" IS NULL) OR ("ownerKind" IN ('DEPARTMENT', 'ROLE') AND "ownerId" IS NOT NULL))
);
ALTER TABLE "hr"."employee_onboarding_tasks" ADD CONSTRAINT "employee_onboarding_tasks_reasons_check" CHECK (
  ("deferredAt" IS NULL OR ("deferredUntil" IS NOT NULL AND "deferredReason" IS NOT NULL))
  AND ("waivedAt" IS NULL OR "waivedReason" IS NOT NULL)
);
ALTER TABLE "hr"."employee_offboarding_tasks" ADD CONSTRAINT "employee_offboarding_tasks_reasons_check" CHECK (
  ("deferredAt" IS NULL OR ("deferredUntil" IS NOT NULL AND "deferredReason" IS NOT NULL))
  AND ("waivedAt" IS NULL OR "waivedReason" IS NOT NULL)
);
