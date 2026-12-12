import { prisma } from "@/lib/prisma";
import { cleanHiddenCards, type HomeCardId } from "@/src/core/dashboard/home-cards";

/** The Home cards this person has hidden. */
export async function getHiddenHomeCards(userId: string): Promise<HomeCardId[]> {
  try {
    const row = await prisma.userHomeLayout.findUnique({
      where: { userId },
      select: { hiddenCards: true },
    });
    return cleanHiddenCards(row?.hiddenCards ?? []);
  } catch (error) {
    // Only decides what is shown; never take Home down over it.
    console.error("Unable to load the Home card choice:", error);
    return [];
  }
}
