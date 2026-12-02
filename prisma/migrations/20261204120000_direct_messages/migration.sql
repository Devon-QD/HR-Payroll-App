-- Direct messages — Phase F step 7: private conversations readable only by
-- their participants.
--
-- ADDITIVE ONLY, under the no-overwrite rule:
--   * new enums and new tables only (no ALTER of an existing table, so no
--     existing row's contents change); foreign keys only between the new
--     tables;
--   * one new permission (messages.use) and its grant on the system EMPLOYEE
--     role and SYSTEM_ADMINISTRATOR, inserted with ON CONFLICT DO NOTHING /
--     WHERE NOT EXISTS — never updated or deleted.
-- No setting row is inserted: a missing `messages.enabled` row means OFF.
-- Message bodies are encrypted by the application; nothing here stores text.

-- CreateEnum
CREATE TYPE "core"."MessageConversationKind" AS ENUM ('DIRECT', 'GROUP');

-- CreateEnum
CREATE TYPE "core"."DirectMessageKind" AS ENUM ('MESSAGE', 'SYSTEM');

-- CreateTable
CREATE TABLE "core"."message_conversations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" "core"."MessageConversationKind" NOT NULL,
    "directKey" TEXT,
    "titleCiphertext" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."message_conversation_keys" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "masterKeyId" TEXT NOT NULL,
    "wrappedKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_conversation_keys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."message_participants" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "lastReadAt" TIMESTAMP(3),
    "mutedAt" TIMESTAMP(3),
    "addedByUserId" TEXT,

    CONSTRAINT "message_participants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "core"."direct_messages" (
    "id" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "senderUserId" TEXT NOT NULL,
    "kind" "core"."DirectMessageKind" NOT NULL DEFAULT 'MESSAGE',
    "bodyCiphertext" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),
    "purgedAt" TIMESTAMP(3),

    CONSTRAINT "direct_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "message_conversations_directKey_key" ON "core"."message_conversations"("directKey");

-- CreateIndex
CREATE INDEX "message_conversations_organizationId_lastMessageAt_idx" ON "core"."message_conversations"("organizationId", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "message_conversation_keys_conversationId_keyVersion_masterK_key" ON "core"."message_conversation_keys"("conversationId", "keyVersion", "masterKeyId");

-- CreateIndex
CREATE INDEX "message_participants_userId_leftAt_idx" ON "core"."message_participants"("userId", "leftAt");

-- CreateIndex
CREATE UNIQUE INDEX "message_participants_conversationId_userId_key" ON "core"."message_participants"("conversationId", "userId");

-- CreateIndex
CREATE INDEX "direct_messages_conversationId_createdAt_idx" ON "core"."direct_messages"("conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "direct_messages_createdAt_idx" ON "core"."direct_messages"("createdAt");

-- AddForeignKey
ALTER TABLE "core"."message_conversation_keys" ADD CONSTRAINT "message_conversation_keys_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "core"."message_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."message_participants" ADD CONSTRAINT "message_participants_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "core"."message_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "core"."direct_messages" ADD CONSTRAINT "direct_messages_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "core"."message_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- 1. Permission (catalogue code; see prisma/access-catalog.ts).
INSERT INTO "core"."permissions" ("id", "code", "name", "moduleKey", "isActive", "createdAt", "updatedAt")
SELECT 'perm_' || substr(md5(v.code), 1, 24), v.code, v.name, v.module_key, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (VALUES
  ('messages.use', 'Send and read your own direct messages (no access to anyone else''s)', 'messages')
) AS v(code, name, module_key)
ON CONFLICT ("code") DO NOTHING;

-- 2. Grant on the built-in EMPLOYEE role (every staff login holds it), matched
--    by code AND isSystem so a hand-made role is never given new grants.
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" = 'messages.use' AND p."isActive" = true
WHERE r."code" = 'EMPLOYEE'
  AND r."isSystem" = true
  AND NOT EXISTS (
    SELECT 1 FROM "core"."role_permissions" x
    WHERE x."roleId" = r."id" AND x."permissionId" = p."id"
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- 3. SYSTEM_ADMINISTRATOR keeps an explicit grant for every permission. This
--    lets an administrator use messages as a participant; it gives NO access
--    to anyone else's conversations (there is no admin read path).
INSERT INTO "core"."role_permissions" ("roleId", "permissionId", "grantedAt", "createdAt", "updatedAt")
SELECT r."id", p."id", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "core"."roles" r
JOIN "core"."permissions" p ON p."code" = 'messages.use'
WHERE r."code" = 'SYSTEM_ADMINISTRATOR'
  AND p."isActive" = true
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
