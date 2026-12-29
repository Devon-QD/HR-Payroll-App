-- Take back: what was said when it came back, and who took it back, beside
-- what was said when it was given out. Additive: both start empty on every
-- stored hand-over; no past note is moved, split or guessed at.
ALTER TABLE "assets"."asset_assignments" ADD COLUMN "returnNotes" TEXT;
ALTER TABLE "assets"."asset_assignments" ADD COLUMN "returnedByUserId" TEXT;
ALTER TABLE "assets"."asset_assignments" ADD CONSTRAINT "asset_assignments_returnedByUserId_fkey" FOREIGN KEY ("returnedByUserId") REFERENCES "core"."users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "asset_assignments_returnedByUserId_idx" ON "assets"."asset_assignments"("returnedByUserId");
