import type { Prisma } from "@/generated/prisma/client";
import { STARTER_CATEGORIES } from "@/src/modules/inventory/lib/starters";

/**
 * Adds the usual kinds of stock that are not there yet (all, or the ones
 * named) with the kinds under them. Anything already there is kept as it is.
 */
export async function addStarterCategories(
  tx: Prisma.TransactionClient,
  organizationId: string,
  options: { only?: readonly string[]; managementGroupId?: string; issueStyle?: string } = {},
): Promise<number> {
  const cats = await tx.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, name: true, parentId: true } });
  const { only, ...own } = options;
  let added = 0;
  for (const [index, starter] of STARTER_CATEGORIES.entries()) {
    if (only && !only.includes(starter.name)) continue;
    let parent = cats.find((c) => !c.parentId && c.name.trim().toLowerCase() === starter.name.toLowerCase());
    if (!parent) {
      parent = await tx.inventoryCategory.create({ data: { organizationId, name: starter.name, sortOrder: index, ...own }, select: { id: true, name: true, parentId: true } });
      added++;
    }
    for (const [childIndex, child] of starter.children.entries()) {
      if (cats.some((c) => c.parentId === parent!.id && c.name.trim().toLowerCase() === child.toLowerCase())) continue;
      await tx.inventoryCategory.create({ data: { organizationId, parentId: parent.id, name: child, sortOrder: childIndex } });
      added++;
    }
  }
  return added;
}
