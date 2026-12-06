-- Asset platform slice 1b: management groups, members, configurable
-- categories and their fields; grants can name a group as subject or scope.
--
-- ADDITIVE ONLY, under the no-overwrite rule: new tables, new nullable
-- columns (assets.categoryDefinitionId, assets.attributes,
-- asset_access_grants.memberGroupId) and a new empty-array column. No
-- existing row is inserted, updated or deleted. Groups and categories are
-- created by an administrator in the app (with an optional starter set).

-- AlterTable
ALTER TABLE "assets"."asset_access_grants" ADD COLUMN     "managementGroupIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "memberGroupId" TEXT;

-- AlterTable
ALTER TABLE "assets"."assets" ADD COLUMN     "attributes" JSONB,
ADD COLUMN     "categoryDefinitionId" TEXT;

-- CreateTable
CREATE TABLE "assets"."asset_management_groups" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_management_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."asset_group_members" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "memberRole" TEXT NOT NULL DEFAULT 'OFFICER',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveUntil" TIMESTAMP(3),
    "createdByUserId" TEXT,
    "endedAt" TIMESTAMP(3),
    "endedByUserId" TEXT,
    "endReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_group_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."asset_category_definitions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "parentId" TEXT,
    "managementGroupId" TEXT,
    "legacyCategory" "assets"."AssetCategory",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_category_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets"."asset_field_definitions" (
    "id" TEXT NOT NULL,
    "categoryDefinitionId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "fieldType" TEXT NOT NULL DEFAULT 'TEXT',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "options" TEXT[],
    "helpText" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_field_definitions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_management_groups_organizationId_code_key" ON "assets"."asset_management_groups"("organizationId", "code");

-- CreateIndex
CREATE INDEX "asset_group_members_groupId_endedAt_idx" ON "assets"."asset_group_members"("groupId", "endedAt");

-- CreateIndex
CREATE INDEX "asset_group_members_userId_endedAt_idx" ON "assets"."asset_group_members"("userId", "endedAt");

-- CreateIndex
CREATE INDEX "asset_category_definitions_parentId_idx" ON "assets"."asset_category_definitions"("parentId");

-- CreateIndex
CREATE INDEX "asset_category_definitions_managementGroupId_idx" ON "assets"."asset_category_definitions"("managementGroupId");

-- CreateIndex
CREATE UNIQUE INDEX "asset_category_definitions_organizationId_code_key" ON "assets"."asset_category_definitions"("organizationId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "asset_category_definitions_organizationId_legacyCategory_key" ON "assets"."asset_category_definitions"("organizationId", "legacyCategory");

-- CreateIndex
CREATE UNIQUE INDEX "asset_field_definitions_categoryDefinitionId_key_key" ON "assets"."asset_field_definitions"("categoryDefinitionId", "key");

-- CreateIndex
CREATE INDEX "asset_access_grants_memberGroupId_revokedAt_idx" ON "assets"."asset_access_grants"("memberGroupId", "revokedAt");

-- CreateIndex
CREATE INDEX "assets_categoryDefinitionId_idx" ON "assets"."assets"("categoryDefinitionId");

-- AddForeignKey
ALTER TABLE "assets"."assets" ADD CONSTRAINT "assets_categoryDefinitionId_fkey" FOREIGN KEY ("categoryDefinitionId") REFERENCES "assets"."asset_category_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_access_grants" ADD CONSTRAINT "asset_access_grants_memberGroupId_fkey" FOREIGN KEY ("memberGroupId") REFERENCES "assets"."asset_management_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_management_groups" ADD CONSTRAINT "asset_management_groups_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_group_members" ADD CONSTRAINT "asset_group_members_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "assets"."asset_management_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_group_members" ADD CONSTRAINT "asset_group_members_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_category_definitions" ADD CONSTRAINT "asset_category_definitions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_category_definitions" ADD CONSTRAINT "asset_category_definitions_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "assets"."asset_category_definitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_category_definitions" ADD CONSTRAINT "asset_category_definitions_managementGroupId_fkey" FOREIGN KEY ("managementGroupId") REFERENCES "assets"."asset_management_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets"."asset_field_definitions" ADD CONSTRAINT "asset_field_definitions_categoryDefinitionId_fkey" FOREIGN KEY ("categoryDefinitionId") REFERENCES "assets"."asset_category_definitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Exactly one subject now that a group can be one.
ALTER TABLE "assets"."asset_access_grants" DROP CONSTRAINT "asset_access_grants_one_subject";
ALTER TABLE "assets"."asset_access_grants"
  ADD CONSTRAINT "asset_access_grants_one_subject"
  CHECK (num_nonnulls("userId", "roleId", "memberGroupId") = 1);

-- Membership roles and field types from the app's catalogues.
ALTER TABLE "assets"."asset_group_members"
  ADD CONSTRAINT "asset_group_members_role"
  CHECK ("memberRole" IN ('PRIMARY', 'ALTERNATE', 'OFFICER', 'VIEWER'));
ALTER TABLE "assets"."asset_field_definitions"
  ADD CONSTRAINT "asset_field_definitions_type"
  CHECK ("fieldType" IN ('TEXT', 'NUMBER', 'DATE', 'SELECT', 'BOOLEAN'));
ALTER TABLE "assets"."asset_field_definitions"
  ADD CONSTRAINT "asset_field_definitions_key"
  CHECK ("key" ~ '^[a-z][a-z0-9_]{0,39}$');
-- A category is never its own parent.
ALTER TABLE "assets"."asset_category_definitions"
  ADD CONSTRAINT "asset_category_definitions_not_own_parent"
  CHECK ("parentId" IS NULL OR "parentId" <> "id");
