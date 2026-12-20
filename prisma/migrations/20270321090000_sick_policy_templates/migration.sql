-- Extended sick leave step 8b: policy templates and import/export.
-- Additive: one new nullable column, and a stage length may now be empty in a
-- draft (a template leaves every number empty). Existing rows are unchanged.

-- AlterTable
ALTER TABLE "hr"."sick_policy_versions" ADD COLUMN     "origin" TEXT;

-- AlterTable
ALTER TABLE "hr"."sick_policy_stages" ALTER COLUMN "length" DROP NOT NULL;
