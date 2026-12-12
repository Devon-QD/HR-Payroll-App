-- Each person's own choice of Home cards (additive: one new, empty table).
CREATE TABLE "core"."user_home_layouts" (
  "userId" TEXT NOT NULL,
  "hiddenCards" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "user_home_layouts_pkey" PRIMARY KEY ("userId")
);

ALTER TABLE "core"."user_home_layouts"
  ADD CONSTRAINT "user_home_layouts_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "core"."users"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
