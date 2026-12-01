-- Communication — Phase F steps 1–2: unified inbox and announcements.
--
-- ADDITIVE ONLY, under the no-overwrite rule:
--   * new enums and new tables only (no ALTER of an existing table, so no
--     existing row's contents change);
--   * permissions, and grants on the matching catalogue roles, are inserted
--     with ON CONFLICT DO NOTHING / WHERE NOT EXISTS — never updated or
--     deleted. Legacy roles keep their grants exactly as they are, except
--     SYSTEM_ADMINISTRATOR, which holds an explicit grant for every
--     permission (no runtime bypass; see 20261201130000).
-- No setting rows are inserted: a missing row means "off" (daily digest) or
-- the built-in defaults (notification preferences).

-- CreateEnum
CREATE TYPE "core"."AnnouncementStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "core"."AnnouncementAudienceKind" AS ENUM ('ALL', 'DEPARTMENT', 'LOCATION', 'ROLE');

-- CreateTable
CREATE TABLE "core"."announcements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "core"."AnnouncementStatus" NOT NULL DEFAULT 'DRAFT',
    "audienceKind" "core"."AnnouncementAudienceKind" NOT NULL DEFAULT 'ALL',
    "audienceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requiresAcknowledgement" BOOLEAN NOT NULL DEFAULT false,
    "acknowledgeBy" DATE,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "publishAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "currentVersion" INTEGER NOT NULL DEFAULT 1,
    "publishedVersion" INTEGER,
    "ackBaselineVersion" INTEGER,
    "createdByUserId" TEXT,
    "updatedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."announcement_versions" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "materialChange" BOOLEAN NOT NULL DEFAULT false,
    "audienceKind" "core"."AnnouncementAudienceKind" NOT NULL DEFAULT 'ALL',
    "audienceIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requiresAcknowledgement" BOOLEAN NOT NULL DEFAULT false,
    "acknowledgeBy" DATE,
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "publishedByUserId" TEXT,

    CONSTRAINT "announcement_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."announcement_attachments" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "uploadedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),
    "removedByUserId" TEXT,

    CONSTRAINT "announcement_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."announcement_recipients" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "employeeId" TEXT,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstOpenedAt" TIMESTAMP(3),
    "lastOpenedAt" TIMESTAMP(3),
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "announcement_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."announcement_acknowledgements" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "acknowledgedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_acknowledgements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."announcement_reminders" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "recipientCount" INTEGER NOT NULL DEFAULT 0,
    "sentByUserId" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "announcement_reminders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."employee_work_locations" (
    "employeeId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "assignedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_work_locations_pkey" PRIMARY KEY ("employeeId")
);

-- CreateTable
CREATE TABLE "core"."inbox_item_states" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "itemKey" TEXT NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "inbox_item_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."user_notification_preferences" (
    "userId" TEXT NOT NULL,
    "preferences" JSONB NOT NULL DEFAULT '{}',
    "digestEnabled" BOOLEAN NOT NULL DEFAULT false,
    "digestLastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_notification_preferences_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "announcements_organizationId_status_idx" ON "core"."announcements"("organizationId", "status");

-- CreateIndex
CREATE INDEX "announcements_status_publishAt_idx" ON "core"."announcements"("status", "publishAt");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_versions_announcementId_version_key" ON "core"."announcement_versions"("announcementId", "version");

-- CreateIndex
CREATE INDEX "announcement_attachments_announcementId_idx" ON "core"."announcement_attachments"("announcementId");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_recipients_announcementId_userId_key" ON "core"."announcement_recipients"("announcementId", "userId");

-- CreateIndex
CREATE INDEX "announcement_recipients_userId_idx" ON "core"."announcement_recipients"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "announcement_acknowledgements_announcementId_version_userId_key" ON "core"."announcement_acknowledgements"("announcementId", "version", "userId");

-- CreateIndex
CREATE INDEX "announcement_acknowledgements_userId_idx" ON "core"."announcement_acknowledgements"("userId");

-- CreateIndex
CREATE INDEX "announcement_reminders_announcementId_version_kind_idx" ON "core"."announcement_reminders"("announcementId", "version", "kind");

-- CreateIndex
CREATE INDEX "employee_work_locations_organizationId_locationId_idx" ON "core"."employee_work_locations"("organizationId", "locationId");

-- CreateIndex
CREATE UNIQUE INDEX "inbox_item_states_userId_itemKey_key" ON "core"."inbox_item_states"("userId", "itemKey");

-- AddForeignKey
ALTER TABLE "core"."announcements" ADD CONSTRAINT "announcements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."announcement_versions" ADD CONSTRAINT "announcement_versions_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "core"."announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."announcement_attachments" ADD CONSTRAINT "announcement_attachments_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "core"."announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."announcement_recipients" ADD CONSTRAINT "announcement_recipients_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "core"."announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."announcement_acknowledgements" ADD CONSTRAINT "announcement_acknowledgements_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "core"."announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."announcement_reminders" ADD CONSTRAINT "announcement_reminders_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "core"."announcements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 1. Permissions (catalogue codes; see prisma/access-catalog.ts).
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('announcements.manage', 'Write announcements and see acknowledgement tracking', 'announcements'),
  ('announcements.publish', 'Publish, schedule and remind on announcements', 'announcements')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Grants on the matching catalogue roles only (HR Officer, Administrator,
--    Super Administrator), matched by their deterministic catalogue id so a
--    hand-made role sharing a code is never given new grants.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('HR_OFFICER', 'announcements.manage'),
  ('HR_OFFICER', 'announcements.publish'),
  ('ADMINISTRATOR', 'announcements.manage'),
  ('ADMINISTRATOR', 'announcements.publish'),
  ('SUPER_ADMINISTRATOR', 'announcements.manage'),
  ('SUPER_ADMINISTRATOR', 'announcements.publish')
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

-- 3. SYSTEM_ADMINISTRATOR keeps an explicit grant for every permission.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" IN ('announcements.manage', 'announcements.publish')
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
  AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
