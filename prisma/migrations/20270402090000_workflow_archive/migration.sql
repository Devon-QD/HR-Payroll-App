-- Workflow Studio, step 5: a workflow can be put away and brought back.
-- Additive only: no stored row is changed. To go back: bring archived
-- workflows back first, then drop the two columns.
ALTER TABLE "core"."workflow_templates"
  ADD COLUMN "archivedAt" TIMESTAMP(3),
  ADD COLUMN "archivedByUserId" TEXT;
