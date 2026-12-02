-- Communication — Phase F step 4: Help desk (HR, Accounts, Assets).
--
-- ADDITIVE ONLY, under the no-overwrite rule:
--   * new enums and new tables only (no ALTER of an existing table, so no
--     existing row's contents change; the only ALTERs add foreign keys
--     between the tables created here);
--   * permissions, and grants on the matching catalogue roles, are inserted
--     with ON CONFLICT DO NOTHING / WHERE NOT EXISTS — never updated or
--     deleted. Legacy roles keep their grants exactly as they are.
--   * SYSTEM_ADMINISTRATOR (which holds an explicit grant for every
--     permission, see 20261201130000) gets the desk permissions EXCEPT
--     desk.confidential: confidential cases are for assigned handlers only,
--     with no automatic admin access (roadmap §2.2).
-- No setting rows are inserted: a missing `helpdesk.settings` row means the
-- built-in targets (help-desk-catalogue.ts) and a 3-day auto-close.

-- CreateEnum
CREATE TYPE "core"."HelpDeskDesk" AS ENUM ('HR', 'ACCOUNTS', 'ASSETS');

-- CreateEnum
CREATE TYPE "core"."HelpDeskTicketStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'WAITING_ON_STAFF', 'RESOLVED', 'CLOSED');

-- CreateEnum
CREATE TYPE "core"."HelpDeskPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');

-- CreateEnum
CREATE TYPE "core"."HelpDeskMessageKind" AS ENUM ('REQUEST', 'REPLY', 'NOTE', 'EVENT');

-- CreateTable
CREATE TABLE "core"."help_desk_tickets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "desk" "core"."HelpDeskDesk" NOT NULL,
    "category" TEXT NOT NULL,
    "confidential" BOOLEAN NOT NULL DEFAULT false,
    "subject" TEXT NOT NULL,
    "requesterUserId" TEXT NOT NULL,
    "requesterEmployeeId" TEXT,
    "assigneeUserId" TEXT,
    "priority" "core"."HelpDeskPriority" NOT NULL DEFAULT 'NORMAL',
    "status" "core"."HelpDeskTicketStatus" NOT NULL DEFAULT 'OPEN',
    "firstReplyTargetDays" INTEGER NOT NULL,
    "resolutionTargetDays" INTEGER NOT NULL,
    "firstReplyDueAt" TIMESTAMP(3) NOT NULL,
    "resolutionDueAt" TIMESTAMP(3) NOT NULL,
    "firstRepliedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolvedByUserId" TEXT,
    "closedAt" TIMESTAMP(3),
    "closeReason" TEXT,
    "reopenCount" INTEGER NOT NULL DEFAULT 0,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "help_desk_tickets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."help_desk_messages" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "kind" "core"."HelpDeskMessageKind" NOT NULL,
    "authorUserId" TEXT,
    "body" TEXT NOT NULL,
    "eventType" TEXT,
    "visibleToRequester" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "help_desk_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."help_desk_ticket_reads" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastReadAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "help_desk_ticket_reads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "help_desk_tickets_organizationId_desk_status_idx" ON "core"."help_desk_tickets"("organizationId", "desk", "status");

-- CreateIndex
CREATE INDEX "help_desk_tickets_requesterUserId_idx" ON "core"."help_desk_tickets"("requesterUserId");

-- CreateIndex
CREATE INDEX "help_desk_tickets_assigneeUserId_status_idx" ON "core"."help_desk_tickets"("assigneeUserId", "status");

-- CreateIndex
CREATE INDEX "help_desk_tickets_status_resolvedAt_idx" ON "core"."help_desk_tickets"("status", "resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "help_desk_tickets_organizationId_number_key" ON "core"."help_desk_tickets"("organizationId", "number");

-- CreateIndex
CREATE INDEX "help_desk_messages_ticketId_createdAt_idx" ON "core"."help_desk_messages"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "help_desk_ticket_reads_userId_idx" ON "core"."help_desk_ticket_reads"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "help_desk_ticket_reads_ticketId_userId_key" ON "core"."help_desk_ticket_reads"("ticketId", "userId");

-- AddForeignKey
ALTER TABLE "core"."help_desk_messages" ADD CONSTRAINT "help_desk_messages_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "core"."help_desk_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."help_desk_ticket_reads" ADD CONSTRAINT "help_desk_ticket_reads_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "core"."help_desk_tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 1. Permissions (catalogue codes; see prisma/access-catalog.ts).
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('desk.hr.handle', 'Handle HR help-desk requests', 'desk'),
  ('desk.accounts.handle', 'Handle Accounts help-desk requests', 'desk'),
  ('desk.assets.handle', 'Handle Assets help-desk requests', 'desk'),
  ('desk.confidential', 'Handle confidential HR requests (grievances, health) when assigned', 'desk'),
  ('desk.settings', 'Configure help-desk response targets, auto-close and confidential handlers', 'desk')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Grants on the matching catalogue roles only, matched by their
--    deterministic catalogue id so a hand-made role sharing a code is never
--    given new grants.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('HR_OFFICER', 'desk.hr.handle'),
  ('HR_OFFICER', 'desk.confidential'),
  ('PAYROLL_ACCOUNTS_OFFICER', 'desk.accounts.handle'),
  ('ASSET_OFFICER', 'desk.assets.handle'),
  ('ADMINISTRATOR', 'desk.settings'),
  ('SUPER_ADMINISTRATOR', 'desk.settings')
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

-- 3. SYSTEM_ADMINISTRATOR keeps an explicit grant for every permission,
--    except desk.confidential (no automatic admin access to confidential cases).
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" IN ('desk.hr.handle', 'desk.accounts.handle', 'desk.assets.handle', 'desk.settings')
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
  AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
