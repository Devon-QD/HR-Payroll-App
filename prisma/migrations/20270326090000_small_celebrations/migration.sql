-- Small celebrations and thanks (additive: one column with a default, one new table).
-- Whether this person wants small celebrations. On until they say otherwise.
ALTER TABLE "core"."user_home_layouts"
  ADD COLUMN "celebrations" BOOLEAN NOT NULL DEFAULT true;

-- A private thank-you from one person to another, or a work anniversary the
-- person has shared or put away. Only the receiver sees it unless they share it.
CREATE TABLE "hr"."kind_notes" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "toUserId" TEXT NOT NULL,
  "fromUserId" TEXT,
  "message" TEXT,
  "years" INTEGER,
  "seenAt" TIMESTAMP(3),
  "sharedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "kind_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kind_notes_kind_check" CHECK ("kind" IN ('THANKS', 'ANNIVERSARY'))
);
CREATE INDEX "kind_notes_toUserId_createdAt_idx" ON "hr"."kind_notes"("toUserId", "createdAt");
CREATE INDEX "kind_notes_fromUserId_createdAt_idx" ON "hr"."kind_notes"("fromUserId", "createdAt");
CREATE INDEX "kind_notes_organizationId_sharedAt_idx" ON "hr"."kind_notes"("organizationId", "sharedAt");
ALTER TABLE "hr"."kind_notes" ADD CONSTRAINT "kind_notes_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "core"."organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."kind_notes" ADD CONSTRAINT "kind_notes_toUserId_fkey" FOREIGN KEY ("toUserId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "hr"."kind_notes" ADD CONSTRAINT "kind_notes_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
