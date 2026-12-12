"use server";

import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";
import {
  applyHomeCardChange,
  cleanHiddenCards,
  isHomeCardId,
  type HomeCardChange,
} from "@/src/core/dashboard/home-cards";
import { requireActor } from "@/src/modules/auth/data/get-user-capabilities";

export type SaveHomeCardsResult = { ok: true } | { ok: false; message: string };

/**
 * Shows or hides a card on the signed-in person's own Home. A personal
 * display choice: it changes no record and grants no access.
 */
export async function saveHomeCards(change: HomeCardChange): Promise<SaveHomeCardsResult> {
  const actor = await requireActor();
  if (!actor.ok) return { ok: false, message: actor.message };
  // The argument comes from the browser, so its type is only a promise.
  const valid =
    change === "show-all" || (isHomeCardId(change?.card) && typeof change.shown === "boolean");
  if (!valid) return { ok: false, message: "That card is not on Home." };

  const userId = actor.actor.userId;
  await prisma.$transaction(async (tx) => {
    const row = await tx.userHomeLayout.findUnique({ where: { userId }, select: { hiddenCards: true } });
    const hiddenCards = applyHomeCardChange(cleanHiddenCards(row?.hiddenCards ?? []), change);
    await tx.userHomeLayout.upsert({
      where: { userId },
      update: { hiddenCards },
      create: { userId, hiddenCards },
    });
  });
  revalidatePath("/");
  return { ok: true };
}
