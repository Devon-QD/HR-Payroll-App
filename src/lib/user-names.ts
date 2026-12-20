import { prisma } from "@/lib/prisma";
import { actorDisplayName, actorNameSelect } from "@/src/lib/actor-name";

/**
 * Full names by user id. Ids with no user are left out. A user linked to a
 * person record shows that person's current name (see actor-name.ts).
 */
export async function userNames(ids: readonly (string | null | undefined)[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, ...actorNameSelect },
  });
  return new Map(users.map((user) => [user.id, actorDisplayName(user)]));
}
