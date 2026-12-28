-- Asset access can be given to a department: everyone in it (and in the
-- departments under it) has the access while they work there.
-- Additive: a new empty column. No existing row changes.

ALTER TABLE "assets"."asset_access_grants" ADD COLUMN "subjectDepartmentId" TEXT;

ALTER TABLE "assets"."asset_access_grants"
  ADD CONSTRAINT "asset_access_grants_subjectDepartmentId_fkey"
  FOREIGN KEY ("subjectDepartmentId") REFERENCES "hr"."departments"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "asset_access_grants_subjectDepartmentId_revokedAt_idx"
  ON "assets"."asset_access_grants"("subjectDepartmentId", "revokedAt");

-- Still exactly one subject; a department now counts as one. Every existing
-- row already satisfies the new rule.
ALTER TABLE "assets"."asset_access_grants" DROP CONSTRAINT "asset_access_grants_one_subject";
ALTER TABLE "assets"."asset_access_grants"
  ADD CONSTRAINT "asset_access_grants_one_subject"
  CHECK (num_nonnulls("userId", "roleId", "memberGroupId", "subjectDepartmentId") = 1);
