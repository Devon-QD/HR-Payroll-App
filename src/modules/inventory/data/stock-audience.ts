import { prisma } from "@/lib/prisma";
import { loadGrantUsers, type AudienceUser } from "@/src/modules/assets/data/asset-audience";
import { stockRegisterOf, wholeRegisters } from "@/src/modules/inventory/lib/stock-registers";

/**
 * For notifications (no session): who manages the stock in every one of these
 * categories through a register. People with a stock role are not included;
 * callers already ask for those.
 */
export async function loadStockManagers(organizationId: string): Promise<(categoryIds: readonly string[]) => AudienceUser[]> {
  const [{ grants }, nodes] = await Promise.all([
    loadGrantUsers(organizationId),
    prisma.inventoryCategory.findMany({ where: { organizationId }, select: { id: true, parentId: true, managementGroupId: true } }),
  ]);
  const people = new Map<string, { user: AudienceUser; registers: Set<string> }>();
  for (const { grant, users } of grants) {
    const { manage } = wholeRegisters([grant]);
    for (const user of manage.size > 0 ? users : []) {
      const known = people.get(user.id) ?? { user, registers: new Set<string>() };
      for (const id of manage) known.registers.add(id);
      people.set(user.id, known);
    }
  }
  return (categoryIds) => {
    const registers = [...new Set(categoryIds.map((id) => stockRegisterOf(id, nodes)))];
    if (registers.length === 0 || registers.includes(null)) return [];
    return [...people.values()].filter((person) => registers.every((id) => person.registers.has(id!))).map((person) => person.user);
  };
}
