"use server";

import { prisma } from "@/lib/prisma";
import { type DisplayChoices, parseDisplayChoices } from "@/src/lib/theme/display-choices";
import { requireCurrentUser } from "@/src/modules/auth/data/get-current-user";

/** Theme, text size or animations, for the signed-in person on every device. */
export async function rememberDisplayChoice(choice: DisplayChoices): Promise<void> {
  const user = await requireCurrentUser();
  const picked = parseDisplayChoices(choice);
  if (Object.keys(picked).length === 0) return;
  // Merged in one step, so two choices made quickly are both kept.
  await prisma.$executeRaw`
    INSERT INTO "core"."user_home_layouts" ("userId", "displayChoices", "updatedAt")
    VALUES (${user.id}, ${JSON.stringify(picked)}::jsonb, now())
    ON CONFLICT ("userId") DO UPDATE
    SET "displayChoices" = COALESCE("user_home_layouts"."displayChoices", '{}'::jsonb) || EXCLUDED."displayChoices", "updatedAt" = now()`;
}
