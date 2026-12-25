-- Each person's own favourite reports, and when they last opened one
-- (additive: one new, empty table).
CREATE TABLE "core"."user_report_marks" (
  "userId" TEXT NOT NULL,
  "reportId" TEXT NOT NULL,
  "isFavourite" BOOLEAN NOT NULL DEFAULT false,
  "openedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "user_report_marks_pkey" PRIMARY KEY ("userId", "reportId")
);

ALTER TABLE "core"."user_report_marks"
  ADD CONSTRAINT "user_report_marks_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "core"."users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
