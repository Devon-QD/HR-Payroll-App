-- Getting started on My Profile (additive: one empty column).
-- Which welcome steps this person has looked at, and whether they put it away.
ALTER TABLE "core"."user_home_layouts"
  ADD COLUMN "gettingStarted" TEXT[] DEFAULT ARRAY[]::TEXT[];
